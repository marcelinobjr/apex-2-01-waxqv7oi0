// pocketbase/hooks/industrial_physical_installation_v2.js
// APEX 2.01 — ETAPA F1A — INSTALAÇÃO FÍSICA TRANSACIONAL POR COCKPIT.
//
// Rota: POST /backend/v1/engineering/v2/physical-installation
//
// Em UMA ÚNICA $app.runInTransaction esta rota:
// 1. GATE (F1A-16): INDUSTRIAL_ORDERS_ENABLED env, default 'false'. Desativado,
//    responde EXPLICITAMENTE (pt-BR) que está indisponível, SEM qualquer efeito.
//    Nenhum parâmetro do cliente contorna o gate; RD_SPECIFICATIONS_ENABLED é
//    igualmente respeitado (especificações continuam gateadas no próprio hook
//    de registro — aqui apenas a instalação é gateada pela ordem industrial).
// 2. Valida escopo DENTRO da transação (nunca confia no cliente): propriedade
//    da carreira, equipe gerenciada, temporada operacional, família válida da
//    Política V1 (unidades de potência EXCLUÍDAS — F1A-18), cockpit 1|2.
// 3. RE-LER registros dentro da MESMA transação (item 7 do escopo F1A):
//    (a) unidade NOVA a instalar — car_components; (b) unidade ATUAL instalada
//    no cockpit de destino (expectativa do cliente — F1A-20); (c) releitura de
//    estado do fim de semana (parque fechado / sessões executadas ⇒ bloqueio
//    conservador — item 6).
// 4. Executa atomicamente: retirar a unidade anterior do cockpit; retorná-la ao
//    estoque preservando ID, serial, especificação, versão, integridade,
//    quilometragem e históricos (instalação ≠ revisão; NUNCA volta a 100% nem
//    zera km); instalar a nova unidade EXCLUSIVAMENTE no cockpit selecionado;
//    registrar histórico de ambas as unidades; persistir recibo operacional
//    IDEMPOTENTE de custo ZERO (career_receipts — US$ 0, teto 0, 0 pontos,
//    sem lançamento financeiro fictício — item 9).
// 5. IDEMPOTÊNCIA (F1A-17): a chave do cliente identifica UMA operação
//    específica. Reenvio da MESMA chave com os MESMOS parâmetros devolve o
//    recibo original sem nova mutação. A chave NÃO é permanente: outra chave
//    (outra sequência/unidade) permite substituições legítimas sucessivas
//    V1→V2→V1→V2. Reenvio com a mesma chave e parâmetros DIFERENTES ⇒ rejeição.
// 6. CONCORRÊNCIA (F1A-11/13): validação de disponibilidade + atualização
//    física + recibo idempotente na MESMA transação; dupla instalação da mesma
//    unidade, duas unidades da mesma família no mesmo cockpit e reivindicação
//    simultânea de uma reserva por ambos os carros são impedidas pela releitura
//    transacional (o índice único do recibo decide corridas ⇒ rollback integral).
// 7. F1A-19: conflito com autorização de REVISÃO ativa da mesma unidade ⇒
//    bloqueio (industrial_orders REVISION não cancelada para a unidade).
// 8. Qualquer falha ⇒ ROLLBACK INTEGRAL. O cockpit nunca fica sem componente
//    nem com dois componentes da mesma família; inventários inconsistentes não
//    são corrigidos silenciosamente.
//
// Observação de plataforma: a JSVM executa cada callback em pool separado —
// todos os helpers e tabelas ficam DENTRO deste callback.

routerAdd('POST', '/backend/v1/engineering/v2/physical-installation', (c) => {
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
  const POWER_UNIT_FAMILIES = ['engine']
  const FAMILY_LABELS = {
    floor: 'Assoalho',
    diffuser: 'Difusor',
    brakes: 'Freios',
    front_wing: 'Asa Dianteira',
    rear_wing: 'Asa Traseira',
    gearbox: 'Câmbio',
    sidepods: 'Pontonas',
    suspension: 'Suspensão',
  }
  const MIN_INTEGRITY_PCT = 25 // PHYSICAL_INVENTORY_MIN_CONDITION_PCT
  const GATE_DISABLED_MSG =
    'A instalação física da Engenharia V2 está INDISPONÍVEL: gates ' +
    'INDUSTRIAL_ORDERS_ENABLED/RD_SPECIFICATIONS_ENABLED desativados (Etapa F1B pendente). ' +
    'Nenhum efeito financeiro ou físico foi produzido.'

  function industrialEnabled() {
    const flag = String($os.getenv('INDUSTRIAL_ORDERS_ENABLED') || 'false')
      .trim()
      .toLowerCase()
    return flag === 'true' || flag === '1'
  }
  function rdSpecsEnabled() {
    const flag = String($os.getenv('RD_SPECIFICATIONS_ENABLED') || 'false')
      .trim()
      .toLowerCase()
    return flag === 'true' || flag === '1'
  }
  function asArray(v) {
    if (Array.isArray(v)) return v
    try {
      const p = JSON.parse(String(v || '[]'))
      return Array.isArray(p) ? p : []
    } catch (_) {
      return []
    }
  }
  function asObject(v) {
    if (v && typeof v === 'object' && !Array.isArray(v)) return v
    try {
      const p = JSON.parse(String(v || '{}'))
      return p && typeof p === 'object' && !Array.isArray(p) ? p : {}
    } catch (_) {
      return {}
    }
  }
  function unitDto(rec) {
    return {
      id: rec.get('id'),
      physicalSerial: String(rec.get('physical_serial') || ''),
      componentType: String(rec.get('component_type') || ''),
      specificationId: String(rec.get('specification_id') || ''),
      conditionPct: Number(rec.get('condition_pct') || 0),
      mileageKm: Number(rec.get('mileage_km') || 0),
      status: String(rec.get('status') || ''),
      isInstalled: !!rec.getBool('is_installed'),
      carIndex: Number(rec.get('car_index') || 0),
      seasonYear: Number(rec.get('season_year') || 0),
    }
  }
  function receiptDto(rec) {
    return {
      id: rec.get('id'),
      idempotencyKey: String(rec.get('idempotency_key') || ''),
      actionType: String(rec.get('action_type') || ''),
      status: String(rec.get('status') || ''),
      payload: rec.get('payload') || {},
    }
  }

  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id
  const body = c.requestInfo().body || {}

  const careerId = String(body.career_id || '').trim()
  const teamId = String(body.team_id || '').trim()
  const seasonYear = Math.floor(Number(body.season_year || 0))
  const componentType = String(body.component_type || '').trim()
  const targetCockpit = Math.floor(Number(body.target_cockpit || 0))
  const newUnitId = String(body.new_unit_id || '').trim()
  const currentUnitId = String(body.current_unit_id || '').trim()
  const idempotencyKey = String(body.idempotency_key || '').trim()

  // F1A-16: GATE — responde EXPLICITAMENTE que está indisponível, sem efeito.
  // Nenhum parâmetro do cliente contorna o bloqueio (o cliente também não pode
  // autorizar: a verificação é SEMPRE pelo env do servidor).
  if (!industrialEnabled() || !rdSpecsEnabled()) {
    return c.json(200, {
      ok: false,
      disabled: true,
      code: 'FEATURE_DISABLED',
      message: GATE_DISABLED_MSG,
    })
  }

  if (!careerId) throw new BadRequestError('career_id é obrigatório.')
  if (!teamId) throw new BadRequestError('team_id é obrigatório.')
  if (!Number.isInteger(seasonYear) || seasonYear <= 0) {
    throw new BadRequestError('season_year deve ser um ano inteiro válido.')
  }
  if (targetCockpit !== 1 && targetCockpit !== 2) {
    throw new BadRequestError('target_cockpit deve ser 1 ou 2 (identidade do cockpit).')
  }
  if (!newUnitId) throw new BadRequestError('new_unit_id é obrigatório.')
  if (!idempotencyKey) {
    throw new BadRequestError('idempotency_key é obrigatório (identidade da operação).')
  }
  if (POWER_UNIT_FAMILIES.indexOf(componentType) >= 0) {
    throw new BadRequestError(
      'Unidades de potência são integralmente EXCLUÍDAS da instalação física da Engenharia V2 (F1A-18).',
    )
  }
  if (FAMILIES.indexOf(componentType) < 0) {
    throw new BadRequestError(
      'Família inválida ou fora da Política Industrial V1: ' + componentType + '.',
    )
  }

  const career = $app.findRecordById('careers', careerId)
  if (!career || String(career.get('user_id') || '') !== userId) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }
  if (String(career.get('managed_team_id') || '') !== teamId) {
    throw new ForbiddenError(
      'Equipe não autorizada: somente a equipe gerenciada pela carreira pode instalar unidades físicas.',
    )
  }
  if (Number(career.get('current_year') || 0) !== seasonYear) {
    throw new BadRequestError(
      'Temporada informada (' +
        seasonYear +
        ') não é a temporada operacional da carreira (' +
        Number(career.get('current_year') || 0) +
        ').',
    )
  }

  const receiptsCol = $app.findCollectionByNameOrId('career_receipts')
  const carComponentsCol = $app.findCollectionByNameOrId('car_components')

  const now = new Date().toISOString()
  // career_receipts.idempotency_key tem max:120 (migração 0004). A chave do
  // cliente é validada ≤100 e o prefixo curto 'F1A:' reserva folga para o
  // limite do campo — nunca estourar (F1A-17: a chave É a identidade).
  const receiptKey = 'F1A:' + idempotencyKey
  if (receiptKey.length > 120) {
    throw new BadRequestError(
      'Chave de idempotência inválida: excede o tamanho máximo suportado (120).',
    )
  }
  if (idempotencyKey.length > 100) {
    throw new BadRequestError('idempotency_key do cliente deve ter no máximo 100 caracteres.')
  }

  let response = null
  $app.runInTransaction(function (txApp) {
    // ---------------------------------------------------------------
    // 0) IDEMPOTÊNCIA (F1A-12): mesma chave + mesmos parâmetros ⇒ devolve o
    //    recibo original SEM nova mutação. A chave não é permanente: cada
    //    substituição legítima futura usa NOVA chave (F1A-17).
    // ---------------------------------------------------------------
    const existingReceipts = txApp.findRecordsByFilter(
      'career_receipts',
      'idempotency_key = {:k}',
      '',
      1,
      0,
      { k: receiptKey },
    )
    if (existingReceipts.length > 0) {
      const receipt = existingReceipts[0]
      const payload = asObject(receipt.get('payload') || {})
      // Correspondência integral do escopo: divergência em QUALQUER campo
      // (carreira, usuário, equipe, temporada, família, cockpit, unidades)
      // ⇒ REJEIÇÃO — nunca se devolvem dados de outro escopo (F1A-09/10).
      const sameScope =
        String(payload.careerId || '') === careerId &&
        String(payload.userId || '') === userId &&
        String(payload.teamId || '') === teamId &&
        Number(payload.seasonYear || 0) === seasonYear &&
        String(payload.family || '') === componentType &&
        Number(payload.targetCockpit || 0) === targetCockpit &&
        String(payload.newUnitId || '') === newUnitId &&
        String(payload.removedUnitId || '') === currentUnitId
      if (!sameScope) {
        throw new BadRequestError(
          'A chave de idempotência corresponde a uma instalação com parâmetros DIFERENTES ' +
            '(escopo, família, cockpit ou unidades). Solicitação rejeitada — nenhuma mutação produzida.',
        )
      }
      response = {
        ok: true,
        idempotent: true,
        receipt: receiptDto(receipt),
        message:
          'Instalação física já processada anteriormente — recibo original devolvido, ' +
          'nenhuma nova mutação (US$ 0, teto 0, 0 pontos).',
      }
      return
    }

    // ---------------------------------------------------------------
    // 1) ELEGIBILIDADE — tudo RELIDO dentro da transação (item 5/7).
    // ---------------------------------------------------------------
    const newUnits = txApp.findRecordsByFilter('car_components', 'id = {:uid}', '', 1, 0, {
      uid: newUnitId,
    })
    if (newUnits.length === 0) {
      throw new NotFoundError('Unidade selecionada não encontrada no inventário físico persistido.')
    }
    const newUnit = newUnits[0]
    const unitCareer = String(newUnit.get('career_id') || '')
    const unitUser = String(newUnit.get('user_id') || '')
    const unitTeam = String(newUnit.get('team_id') || '')
    const unitSeason = Math.floor(Number(newUnit.get('season_year') || 0))
    const unitFamily = String(newUnit.get('component_type') || '')
    const unitStatus = String(newUnit.get('status') || '')
    const unitCondition = Number(
      newUnit.get('condition_pct') == null ? 0 : newUnit.get('condition_pct'),
    )
    const unitInstalled = !!newUnit.getBool('is_installed')
    const unitCarIndex = Math.floor(Number(newUnit.get('car_index') || 0))
    const unitSpecId = String(newUnit.get('specification_id') || '')

    if (unitUser !== userId) {
      throw new ForbiddenError('A unidade selecionada pertence a outro usuário.')
    }
    if (unitCareer !== careerId || unitTeam !== teamId || unitSeason !== seasonYear) {
      throw new BadRequestError(
        'Unidade pertence a outra carreira/equipe/temporada (escopo divergente da requisição) — F1A-09.',
      )
    }
    if (unitFamily !== componentType) {
      throw new BadRequestError(
        'A unidade é da família ' +
          unitFamily +
          ' e não corresponde à posição informada (' +
          componentType +
          ') — F1A-10.',
      )
    }
    if (unitStatus === 'MAINTENANCE' || unitStatus === 'IN_MAINTENANCE') {
      throw new BadRequestError('Unidade está em MANUTENÇÃO e não pode ser instalada — F1A-06.')
    }
    if (
      unitStatus === 'DESTROYED' ||
      unitStatus === 'IRRECOVERABLE' ||
      unitStatus === 'RETIRED' ||
      unitStatus === 'ARCHIVED'
    ) {
      throw new BadRequestError(
        'Unidade em estado ' +
          unitStatus +
          ' não é elegível (destruída, irrecuperável, ' +
          'aposentada ou arquivada) — F1A-07.',
      )
    }
    if (unitCondition <= MIN_INTEGRITY_PCT) {
      throw new BadRequestError(
        'Integridade da unidade (' + unitCondition + '%) ≤ 25%: instalação bloqueada — F1A-08.',
      )
    }
    // car_index é BASE 1 (migração 0004: min:1/max:2 — carro 1 ou 2; chassi C1
    // ⇒ car_index 1, chassi C2 ⇒ car_index 2). O cockpit N é car_index N.
    if (unitInstalled && unitCarIndex !== targetCockpit) {
      throw new BadRequestError(
        'A unidade já está instalada no outro cockpit; dupla instalação é proibida — F1A-11.',
      )
    }

    // Vínculo unidade↔especificação: NUNCA inferido do nome V1/V2/V3 (item 5).
    if (!unitSpecId) {
      throw new BadRequestError(
        'Vínculo técnico unidade↔especificação AUSENTE — instalação bloqueada. ' +
          'Vínculos fictícios não são criados para componentes legados.',
      )
    }
    const specs = txApp.findRecordsByFilter(
      'component_specifications',
      'career_id = {:cid} && specification_id = {:sid}',
      '',
      1,
      0,
      { cid: careerId, sid: unitSpecId },
    )
    if (specs.length === 0) {
      throw new BadRequestError(
        'Vínculo técnico inconsistente: especificação ' +
          unitSpecId +
          ' não encontrada nesta carreira.',
      )
    }
    const spec = specs[0]
    if (String(spec.get('component_type') || '') !== componentType) {
      throw new BadRequestError('A especificação vinculada pertence a outra família — F1A-10.')
    }
    if (
      String(spec.get('team_id') || '') !== teamId ||
      Number(spec.get('season_year') || 0) !== seasonYear
    ) {
      throw new BadRequestError(
        'A especificação vinculada pertence a outro escopo (equipe/temporada) — F1A-09.',
      )
    }
    if (String(spec.get('release_state') || '') !== 'LIBERADA') {
      throw new BadRequestError(
        'A especificação técnica não está LIBERADA — instalação bloqueada (item 5).',
      )
    }

    // F1A-19: conflito com autorização de REVISÃO ativa da mesma unidade.
    const activeRevisions = txApp.findRecordsByFilter(
      'industrial_orders',
      "career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && operation = 'REVISION' && physical_unit_id = {:uid} && state != 'CANCELADA'",
      '',
      1,
      0,
      { cid: careerId, tid: teamId, sy: seasonYear, uid: newUnitId },
    )
    if (activeRevisions.length > 0) {
      throw new BadRequestError(
        'A unidade possui autorização de REVISÃO ativa; instalação e revisão são ' +
          'mutuamente exclusivas — F1A-19.',
      )
    }

    // ---------------------------------------------------------------
    // 2) REGULAMENTO (item 6) — estado persistido do fim de semana, RELIDO
    //    dentro da transação. Bloqueio conservador: estado ausente/incomprovável
    //    ⇒ bloqueio (nunca liberar por ausência de dados).
    // ---------------------------------------------------------------
    const seasons = txApp.findRecordsByFilter(
      'seasons',
      'career_id = {:cid} && year = {:sy}',
      '',
      1,
      0,
      { cid: careerId, sy: seasonYear },
    )
    if (seasons.length === 0) {
      throw new BadRequestError(
        'Temporada não encontrada no calendário desta carreira — instalação bloqueada ' +
          '(estado esportivo incomprovável).',
      )
    }
    const seasonId = String(seasons[0].get('id') || '')
    if (String(seasons[0].get('status') || '') !== 'IN_PROGRESS') {
      throw new BadRequestError(
        'A temporada não está em andamento — instalação bloqueada (estado esportivo incomprovável).',
      )
    }
    const openEvents = txApp.findRecordsByFilter(
      'season_events',
      "season_id = {:sid} && status != 'COMPLETED'",
      'round',
      1,
      0,
      { sid: seasonId },
    )
    if (openEvents.length === 0) {
      throw new BadRequestError(
        'Nenhum GP em janela operacional no calendário — instalação bloqueada ' +
          '(estado esportivo incomprovável).',
      )
    }
    const currentEvent = openEvents[0]
    const evResults = asObject(currentEvent.get('results'))
    const evHomologated = asObject(evResults.homologatedResult)
    if (Object.keys(evHomologated).length > 0) {
      throw new BadRequestError(
        'O GP corrente já registrou homologação oficial de resultado (parque fechado) — ' +
          'instalação bloqueada nesta janela.',
      )
    }
    const wp = asObject(evResults.weekendProgress)
    const wpCurrentStage = String(wp.currentStage || '')
    const wpBriefingCompleted = wp.briefingCompleted === true
    const wpStagesHistory = Array.isArray(wp.stagesHistory) ? wp.stagesHistory : []
    const sessionEvidenceKeys = [
      'homologatedResult',
      'homologatedSprintResult',
      'sprintResult',
      'qualifyingResults',
      'officialGrid',
    ]
    let hasSessionEvidence = Object.keys(evHomologated).length > 0
    for (let i = 0; i < sessionEvidenceKeys.length && !hasSessionEvidence; i++) {
      const ev = evResults[sessionEvidenceKeys[i]]
      if (ev && (!Array.isArray(ev) || ev.length > 0)) {
        hasSessionEvidence = true
      }
    }
    if (!hasSessionEvidence) {
      const freePractice = asObject(wp.freePracticeData)
      const qualifying = asObject(wp.qualifyingData)
      const practiceStages = ['TL1', 'TL2', 'TL3']
      for (let i = 0; i < practiceStages.length && !hasSessionEvidence; i++) {
        const stageData = asObject(freePractice[practiceStages[i]])
        if (
          (Array.isArray(stageData.stintsHistory) && stageData.stintsHistory.length > 0) ||
          (Array.isArray(stageData.leaderboard) && stageData.leaderboard.length > 0)
        ) {
          hasSessionEvidence = true
        }
      }
      if (!hasSessionEvidence) {
        const qualiStages = ['Q1', 'Q2', 'Q3', 'SQ1', 'SQ2', 'SQ3']
        for (let i = 0; i < qualiStages.length && !hasSessionEvidence; i++) {
          if (Object.keys(asObject(qualifying[qualiStages[i]])).length > 0) {
            hasSessionEvidence = true
          }
        }
      }
    }
    if (hasSessionEvidence || wpBriefingCompleted || wpStagesHistory.length > 0) {
      throw new BadRequestError(
        'O GP corrente já está em andamento (fim de semana iniciado) — instalação bloqueada ' +
          'nesta janela (impedimento regulamentar).',
      )
    }
    if (wpCurrentStage && wpCurrentStage !== 'BRIEFING') {
      throw new BadRequestError(
        'O GP corrente está no estágio "' +
          wpCurrentStage +
          '" (parque fechado ou sessão em ' +
          'curso) — instalação bloqueada (impedimento regulamentar).',
      )
    }

    // ---------------------------------------------------------------
    // 3) UNIDADE ATUAL INSTALADA + expectativa do cliente (F1A-20).
    // ---------------------------------------------------------------
    const installedUnits = txApp.findRecordsByFilter(
      'car_components',
      'career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && component_type = {:ct} && is_installed = true && car_index = {:ci}',
      '',
      1,
      0,
      { cid: careerId, tid: teamId, sy: seasonYear, ct: componentType, ci: targetCockpit },
    )
    const installedUnit = installedUnits.length > 0 ? installedUnits[0] : null
    const installedId = installedUnit ? String(installedUnit.get('id') || '') : ''
    if (installedId !== currentUnitId) {
      throw new BadRequestError(
        'A unidade instalada no cockpit ' +
          targetCockpit +
          ' diverge da expectativa do cliente (estado desatualizado) — F1A-20. ' +
          'Reconsulte o inventário e refaça a solicitação com nova chave de idempotência.',
      )
    }
    if (installedId && installedId === newUnitId) {
      throw new BadRequestError(
        'A unidade selecionada já é a instalada neste cockpit; use o caminho idempotente.',
      )
    }

    // ---------------------------------------------------------------
    // 4) EXECUÇÃO ATÔMICA (item 7).
    // ---------------------------------------------------------------
    let removedUnit = null
    let removedId = ''
    if (installedUnit) {
      removedUnit = installedUnit
      removedId = installedId
      const removedCondition = Number(
        removedUnit.get('condition_pct') == null ? 0 : removedUnit.get('condition_pct'),
      )
      // (3) retirar do cockpit + (4) retornar ao estoque quando recuperável,
      // respeitando condição física e estado canônico — PRESERVAÇÃO FÍSICA
      // (item 8): ID, serial, especificação, versão, integridade, quilometragem
      // e históricos INTACTOS. Instalação ≠ revisão: nunca 100%, nunca 0 km.
      const recoverable = removedCondition > MIN_INTEGRITY_PCT
      // PRESERVAR o car_index original (schema: number min:1/max:2 — gravar 0
      // violaria a validação do campo e abortaria a transação). A retirada do
      // cockpit fica provada por is_installed=false + status no estoque.
      removedUnit.set('is_installed', false)
      removedUnit.set('status', recoverable ? 'AVAILABLE_BENCH' : 'MAINTENANCE')
      removedUnit.set(
        'installation_history',
        asArray(removedUnit.get('installation_history')).concat([
          {
            action: 'REMOVED_TO_STOCK',
            timestamp: now,
            carIndex: targetCockpit,
            counterpartyUnitId: newUnitId,
            idempotencyKey: idempotencyKey,
            reason:
              'Substituição F1A: retirada do cockpit ' +
              targetCockpit +
              ' e retorno ao estoque ' +
              'preservando integridade (' +
              removedCondition +
              '%), serial, versão e quilometragem.',
          },
        ]),
      )
      try {
        txApp.save(removedUnit)
      } catch (e) {
        throw new BadRequestError(
          'Falha ao retornar a unidade anterior ao estoque — ROLLBACK INTEGRAL da substituição.',
        )
      }
    }

    // (5) instalar a nova unidade EXCLUSIVAMENTE no cockpit selecionado.
    // car_index BASE 1 (min:1/max:2): cockpit 1 ⇒ car_index 1, cockpit 2 ⇒ 2.
    newUnit.set('is_installed', true)
    newUnit.set('car_index', targetCockpit)
    newUnit.set('status', 'ACTIVE_INSTALLED')
    newUnit.set('driver_id', String(newUnit.get('driver_id') || ''))
    newUnit.set(
      'installation_history',
      asArray(newUnit.get('installation_history')).concat([
        {
          action: 'INSTALLED',
          timestamp: now,
          carIndex: targetCockpit,
          counterpartyUnitId: removedId || null,
          idempotencyKey: idempotencyKey,
          reason:
            'Instalação física F1A no cockpit ' +
            targetCockpit +
            ' (Engenharia V2) — sem efeito ' +
            'esportivo nesta etapa (F2 pendente).',
        },
      ]),
    )
    try {
      txApp.save(newUnit)
    } catch (e) {
      // ROLLBACK INTEGRAL: a retirada acima é revertida junto (mesma transação).
      throw new BadRequestError(
        'Falha ao instalar a nova unidade — ROLLBACK INTEGRAL: o cockpit preserva a unidade anterior.',
      )
    }

    // (6) histórico de ambas as unidades + (7) recibo IDEMPOTENTE de custo ZERO
    // (item 9): sem débito, sem teto, sem pontos, sem lançamento fictício.
    const receipt = new Record(receiptsCol)
    receipt.set('career_id', careerId)
    receipt.set('user_id', userId)
    receipt.set('action_type', 'ENGINEERING_INSTALLATION_V2')
    receipt.set('idempotency_key', receiptKey)
    receipt.set('status', 'EXECUTED')
    receipt.set('payload', {
      origin: 'engineering_v2',
      operation: 'PHYSICAL_INSTALLATION',
      careerId: careerId,
      userId: userId,
      teamId: teamId,
      seasonYear: seasonYear,
      family: componentType,
      familyLabel: FAMILY_LABELS[componentType] || componentType,
      targetCockpit: targetCockpit,
      newUnitId: newUnitId,
      removedUnitId: removedId,
      costUsd: 0,
      costCapConsumedUsd: 0,
      industrialPoints: 0,
      seasonOperationalWindow: String(currentEvent.get('id') || ''),
      executedAt: now,
    })
    try {
      txApp.save(receipt)
    } catch (receiptErr) {
      // Corrida concorrente: índice único idx_career_receipts_key decide ⇒
      // ROLLBACK INTEGRAL (retirada e instalação são revertidas junto).
      throw new BadRequestError(
        'O recibo operacional desta instalação acabou de ser lançado por outra requisição ' +
          '(índice único). A transação foi integralmente revertida; repita a solicitação ' +
          'para receber o caminho idempotente.',
      )
    }

    response = {
      ok: true,
      idempotent: false,
      receipt: receiptDto(receipt),
      installedUnit: unitDto(newUnit),
      removedUnit: removedUnit ? unitDto(removedUnit) : null,
      message:
        'Instalação física concluída: unidade ' +
        String(newUnit.get('physical_serial') || '') +
        ' instalada no cockpit ' +
        targetCockpit +
        ' com custo ZERO (US$ 0, teto 0, 0 pontos industriais). Nenhum efeito esportivo ' +
        'aplicado nesta etapa (F2 pendente).',
    }
  })

  return c.json(200, response)
})
