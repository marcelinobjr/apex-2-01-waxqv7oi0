// pocketbase/hooks/driver_market.js
// APEX GP Manager 2.0 - QA-GESTAO-05C4: Contratos, Mercado de Pilotos, Negociações e IA
// Regras e Invariantes:
// - Validação rigorosa de conflitos: nenhum piloto com 2 contratos titulares vigentes simultaneamente.
// - Contratos futuros suportados (vigência posterior preserva titular atual).
// - Idempotência completa com recibos em career_receipts.
// - Integração financeira transacional via career_state e reservas.
// - Jogador e IA compartilham as mesmas regras estruturais.

// ============================================================================
// 1. Guarda em driver_contracts
// ============================================================================
onRecordCreateRequest((e) => {
  const careerId = e.record.get('career_id')
  const driverId = e.record.get('driver_id')
  const teamId = e.record.get('team_id')
  const role = e.record.get('role')
  const status = e.record.get('contract_status')
  const startSeason = Number(e.record.get('start_season'))
  const endSeason = Number(e.record.get('end_season'))

  if (startSeason > endSeason) {
    throw new BadRequestError('start_season não pode ser superior a end_season.')
  }

  // ------------------------------------------------------------------
  // TRANSFER-LOCK-01 (07/12/2026) — DECISÃO DO DONO:
  //   1) a trava começa "desde o primeiro treino" (TL1);
  //   2) "só no GP seguinte" — quem assina agora só corre no próximo GP.
  //
  // POR QUE AQUI: este é o ÚNICO ponto por onde toda gravação de contrato
  // passa. POST /market/sign grava nesta coleção, e a IA (aiDriverMarketService)
  // e o mercado de meio de temporada gravam por createContractRecordDirectly,
  // que NÃO passa por /market/sign — travar só a rota deixaria a IA livre.
  // A regra em si vive em transfer_lock_core.js (escrita UMA vez).
  // ------------------------------------------------------------------
  ;(function garantirTravaDeTransferencia() {
    let temporadaCorrente = 0
    try {
      temporadaCorrente = Number($app.findRecordById('careers', careerId).get('current_year') || 0)
    } catch (_) {
      temporadaCorrente = 0
    }
    if (!temporadaCorrente)
      return // TRANSFER-LOCK-02 (27/12/2026) — DEFEITO CORRIGIDO AQUI.
      //
      // Este arquivo chamava `inicializarTransferLockCore(...)`, uma função que
      // vive em OUTRO arquivo (transfer_lock_core.js). No runtime do PocketBase
      // (goja) **cada hook é um arquivo isolado**: não existe `import`, `require`
      // nem escopo compartilhado entre arquivos. A função, portanto, NUNCA existia
      // aqui e a chamada lançava, em runtime:
      //
      //     ReferenceError: inicializarTransferLockCore is not defined
      //
      // Consequência medida nos logs de produção (27/12/2026 20:26):
      // **TODO** PATCH em driver_contracts respondia 400 com a mensagem genérica
      // "Something went wrong while processing your request." — a caixa vermelha
      // que apareceu no cartão do piloto reserva. Renovar contrato, liberar
      // piloto, o mercado e a própria IA ficaram todos quebrados por isso.
      //
      // Correção: a regra é reimplementada INLINE neste arquivo, dentro de um
      // IIFE (nada declarado no topo, como o verificador do PocketBase exige).
      // Ela é deliberadamente tolerante a falha de leitura: se não der para
      // verificar o estado do fim de semana, **libera** a operação e registra o
      // aviso — travar toda escrita por causa de uma leitura incerta é pior do
      // que o risco que a trava evita (o dono perde a temporada inteira).
    ;(function garantirTravaInline() {
      var STATUS_EM_ANDAMENTO = ['IN_PROGRESS', 'IN_PROGRESS_LOCKED', 'LOCKED']
      var STATUS_FECHAMENTO_PENDENTE = ['RECOVERABLE', 'HOMOLOGATED', 'FINALIZED']
      var CHAVES_SESSAO = ['interactiveSessionState', 'sprintInteractiveState', 'weekendProgress']

      function lerResults(bruto) {
        if (bruto === null || bruto === undefined) return {}
        if (typeof bruto === 'object' && bruto.length === undefined) return bruto
        if (typeof bruto === 'object' && bruto.length === 0) return {}
        var txt = ''
        if (typeof bruto === 'string') {
          txt = bruto
        } else if (typeof bruto === 'object' && typeof bruto[0] === 'number') {
          var partes = []
          for (var b = 0; b < bruto.length; b++) partes.push(String.fromCharCode(bruto[b]))
          txt = partes.join('')
        }
        if (!txt) return {}
        try {
          return JSON.parse(txt) || {}
        } catch (err) {
          return {}
        }
      }

      function etapaIniciada(stage) {
        var s = String(stage || '').toUpperCase()
        return s !== '' && s !== 'GRID' && s !== 'SCHEDULED'
      }

      // Só interessa contrato ATIVO de titular, da temporada corrente.
      var statusContrato = String(e.record.getString('contract_status') || 'ACTIVE').toUpperCase()
      if (statusContrato !== 'ACTIVE') return
      var papel = String(e.record.getString('role') || '').toUpperCase()
      if (papel !== 'PRIMARY_1' && papel !== 'PRIMARY_2') return
      var inicio = Number(e.record.getInt('start_season') || 0)
      var fim = Number(e.record.getInt('end_season') || 0)
      if (inicio > temporadaCorrente) return
      if (fim > 0 && fim < temporadaCorrente) return

      var events = []
      try {
        events = $app.findRecordsByFilter(
          'season_events',
          'career_id = {:careerId}',
          'round',
          200,
          0,
          { careerId: careerId },
        )
      } catch (err) {
        // Sem calendário legível, não bloqueia (ver comentário acima).
        return
      }

      for (var i = 0; i < events.length; i++) {
        var ev = events[i]
        var statusEv = String(ev.get('status') || '').toUpperCase()
        var results = lerResults(ev.get('results'))

        if (STATUS_EM_ANDAMENTO.indexOf(statusEv) >= 0) {
          throw new BadRequestError(
            'Transferência bloqueada: o GP está em andamento (' +
              statusEv +
              '). Pilotos contratados agora só sobem no carro no GP seguinte.',
          )
        }

        if (statusEv === 'SCHEDULED') {
          var wp = results.weekendProgress
          if (wp && typeof wp === 'object' && etapaIniciada(wp.currentStage)) {
            throw new BadRequestError(
              'Transferência bloqueada: o fim de semana já começou (' +
                String(wp.currentStage) +
                '). Pilotos contratados agora só sobem no carro no GP seguinte.',
            )
          }
          var achouSessao = false
          for (var k = 0; k < CHAVES_SESSAO.length; k++) {
            if (results[CHAVES_SESSAO[k]]) achouSessao = true
          }
          if (achouSessao) {
            throw new BadRequestError(
              'Transferência bloqueada: o fim de semana já começou. ' +
                'Pilotos contratados agora só sobem no carro no GP seguinte.',
            )
          }
        }

        if (STATUS_FECHAMENTO_PENDENTE.indexOf(statusEv) >= 0) {
          throw new BadRequestError(
            'Transferência bloqueada: o fechamento da etapa está pendente (' +
              statusEv +
              '). Aguarde a homologação.',
          )
        }
      }
    })()
  })()

  // Se o contrato for ACTIVE ou FUTURE e o papel for ativo (PRIMARY_1, PRIMARY_2 ou RESERVE),
  // garantir que o piloto não tem outro contrato incompatível ativo no mesmo período.
  // Regra 3: Um piloto não pode ocupar simultaneamente dois vínculos ativos incompatíveis
  // (ex.: já é titular de outra equipe, ou já é reserva de outra equipe).
  if (
    (status === 'ACTIVE' || status === 'FUTURE') &&
    (role === 'PRIMARY_1' || role === 'PRIMARY_2' || role === 'RESERVE')
  ) {
    const existing = $app.findRecordsByFilter(
      'driver_contracts',
      'career_id = {:careerId} && driver_id = {:driverId} && (contract_status = "ACTIVE" || contract_status = "FUTURE")',
      '',
      20,
      0,
      { careerId: careerId, driverId: driverId },
    )

    for (let i = 0; i < existing.length; i++) {
      const ec = existing[i]
      const ecRole = ec.get('role')
      if (ecRole === 'PRIMARY_1' || ecRole === 'PRIMARY_2' || ecRole === 'RESERVE') {
        const ecStart = Number(ec.get('start_season'))
        const ecEnd = Number(ec.get('end_season'))
        // Checagem de sobreposição de temporadas
        const overlap = Math.max(startSeason, ecStart) <= Math.min(endSeason, ecEnd)
        if (overlap) {
          throw new BadRequestError(
            'Bloqueio Contratual: O piloto ' +
              driverId +
              ' já possui um vínculo vigente (' +
              ecRole +
              ' em ' +
              ec.get('team_id') +
              ', ' +
              ecStart +
              '-' +
              ecEnd +
              ') incompatível com a nova contratação (' +
              role +
              ', ' +
              startSeason +
              '-' +
              endSeason +
              ').',
          )
        }
      }
    }

    // Regra 1: Cada equipe possui dois titulares e até UM piloto reserva
    if (role === 'RESERVE') {
      const existingTeamReserves = $app.findRecordsByFilter(
        'driver_contracts',
        'career_id = {:careerId} && team_id = {:teamId} && role = "RESERVE" && (contract_status = "ACTIVE" || contract_status = "FUTURE")',
        '',
        10,
        0,
        { careerId: careerId, teamId: teamId },
      )
      for (let j = 0; j < existingTeamReserves.length; j++) {
        const er = existingTeamReserves[j]
        const erStart = Number(er.get('start_season'))
        const erEnd = Number(er.get('end_season'))
        const overlap = Math.max(startSeason, erStart) <= Math.min(endSeason, erEnd)
        if (overlap) {
          throw new BadRequestError(
            'Limite de Vagas: A equipe ' +
              teamId +
              ' já possui o piloto reserva ' +
              er.get('driver_id') +
              ' contratado no período ' +
              erStart +
              '-' +
              erEnd +
              '. Limite: 1 piloto reserva.',
          )
        }
      }
    }
  }

  e.next()
}, 'driver_contracts')

// ============================================================================
// 1-b. TRANSFER-LOCK-01 — guarda em ALTERAÇÃO de driver_contracts
// ============================================================================
// Uma rescisão (/market/terminate), uma promoção RESERVE->PRIMARY ou uma troca
// de piloto mudam quem corre no GP. O create já é coberto pelo hook acima; o
// update NÃO tinha guarda nenhuma.
//
// Avaliamos as DUAS pontas (antes e depois): no update para TERMINATED o estado
// final "não afeta escalação", mas o original afetava — e é justamente a
// rescisão durante o GP que precisa ser bloqueada.
//
// Sempre `e.next()`: um hook de record que não chama mata os handlers seguintes
// e o realtime.
onRecordUpdateRequest((e) => {
  const careerId = e.record.get('career_id')
  if (!careerId) {
    e.next()
    return
  }

  let temporadaCorrente = 0
  try {
    temporadaCorrente = Number($app.findRecordById('careers', careerId).get('current_year') || 0)
  } catch (_) {
    // Carreira inexistente: competência de outro hook de integridade.
    e.next()
    return
  }
  if (!temporadaCorrente) {
    e.next()
    return
  }

  // TRANSFER-LOCK-02 (27/12/2026) — mesma correção do handler de create acima:
  // a função vivia em outro arquivo e não existe em runtime neste hook. Regra
  // inline, avaliando as DUAS pontas (antes e depois): numa rescisão o estado
  // final não afeta a escalação, mas o original afetava — e é justamente a
  // rescisão durante o GP que precisa ser barrada.
  ;(function garantirTravaNoUpdate() {
    var STATUS_EM_ANDAMENTO = ['IN_PROGRESS', 'IN_PROGRESS_LOCKED', 'LOCKED']
    var STATUS_FECHAMENTO_PENDENTE = ['RECOVERABLE', 'HOMOLOGATED', 'FINALIZED']
    var CHAVES_SESSAO = ['interactiveSessionState', 'sprintInteractiveState', 'weekendProgress']

    function lerResults(bruto) {
      if (bruto === null || bruto === undefined) return {}
      if (typeof bruto === 'object' && bruto.length === undefined) return bruto
      if (typeof bruto === 'object' && bruto.length === 0) return {}
      var txt = ''
      if (typeof bruto === 'string') {
        txt = bruto
      } else if (typeof bruto === 'object' && typeof bruto[0] === 'number') {
        var partes = []
        for (var b = 0; b < bruto.length; b++) partes.push(String.fromCharCode(bruto[b]))
        txt = partes.join('')
      }
      if (!txt) return {}
      try {
        return JSON.parse(txt) || {}
      } catch (err) {
        return {}
      }
    }

    function etapaIniciada(stage) {
      var s = String(stage || '').toUpperCase()
      return s !== '' && s !== 'GRID' && s !== 'SCHEDULED'
    }

    function afetaEscalacao(rec) {
      if (!rec) return false
      var status = String(rec.getString('contract_status') || 'ACTIVE').toUpperCase()
      if (status !== 'ACTIVE') return false
      var papel = String(rec.getString('role') || '').toUpperCase()
      if (papel !== 'PRIMARY_1' && papel !== 'PRIMARY_2') return false
      var inicio = Number(rec.getInt('start_season') || 0)
      var fim = Number(rec.getInt('end_season') || 0)
      if (inicio > temporadaCorrente) return false
      if (fim > 0 && fim < temporadaCorrente) return false
      return true
    }

    var original = null
    try {
      original = $app.findRecordById('driver_contracts', e.record.id)
    } catch (_) {
      original = null
    }

    if (!afetaEscalacao(e.record) && !afetaEscalacao(original)) return

    var events = []
    try {
      events = $app.findRecordsByFilter(
        'season_events',
        'career_id = {:careerId}',
        'round',
        200,
        0,
        { careerId: careerId },
      )
    } catch (err) {
      return // sem calendário legível, não bloqueia
    }

    for (var i = 0; i < events.length; i++) {
      var ev = events[i]
      var statusEv = String(ev.get('status') || '').toUpperCase()
      var results = lerResults(ev.get('results'))

      if (STATUS_EM_ANDAMENTO.indexOf(statusEv) >= 0) {
        throw new BadRequestError(
          'Transferência bloqueada: o GP está em andamento (' +
            statusEv +
            '). Pilotos contratados agora só sobem no carro no GP seguinte.',
        )
      }

      if (statusEv === 'SCHEDULED') {
        var wp = results.weekendProgress
        if (wp && typeof wp === 'object' && etapaIniciada(wp.currentStage)) {
          throw new BadRequestError(
            'Transferência bloqueada: o fim de semana já começou (' +
              String(wp.currentStage) +
              '). Pilotos contratados agora só sobem no carro no GP seguinte.',
          )
        }
        var achouSessao = false
        for (var k = 0; k < CHAVES_SESSAO.length; k++) {
          if (results[CHAVES_SESSAO[k]]) achouSessao = true
        }
        if (achouSessao) {
          throw new BadRequestError(
            'Transferência bloqueada: o fim de semana já começou. ' +
              'Pilotos contratados agora só sobem no carro no GP seguinte.',
          )
        }
      }

      if (STATUS_FECHAMENTO_PENDENTE.indexOf(statusEv) >= 0) {
        throw new BadRequestError(
          'Transferência bloqueada: o fechamento da etapa está pendente (' +
            statusEv +
            '). Aguarde a homologação.',
        )
      }
    }
  })()

  e.next()
}, 'driver_contracts')

// ============================================================================
// 2. Endpoint de Proposta / Negociação: POST /backend/v1/market/propose
// ============================================================================
routerAdd('POST', '/backend/v1/market/propose', (c) => {
  const authRecord = c.auth
  if (!authRecord) {
    throw new UnauthorizedError('Usuário não autenticado.')
  }
  const userId = authRecord.id

  const body = c.requestInfo().body || {}
  const careerId = body.career_id
  const driverId = body.driver_id
  const teamId = body.team_id
  const targetRole = body.target_role || 'PRIMARY_1'
  const targetStartSeason = Number(body.target_start_season)
  const targetDurationYears = Number(body.target_duration_years || 1)
  const offeredSalary = Number(body.offered_salary || 0)
  const offeredBonus = Number(body.offered_bonus || 0)
  const idempotencyKey = body.idempotency_key
  const isAiTeam = body.is_ai_team === true

  if (!careerId || !driverId || !teamId) {
    throw new BadRequestError('career_id, driver_id e team_id são obrigatórios.')
  }
  if (!idempotencyKey || idempotencyKey.trim().length < 8) {
    throw new BadRequestError('idempotency_key válida é obrigatória.')
  }
  if (offeredSalary <= 0) {
    throw new BadRequestError('offered_salary deve ser positivo.')
  }

  // Idempotência
  const existingReceipts = $app.findRecordsByFilter(
    'career_receipts',
    'idempotency_key = {:key}',
    '',
    1,
    0,
    { key: idempotencyKey },
  )
  if (existingReceipts.length > 0) {
    const r = existingReceipts[0]
    return c.json(200, {
      success: true,
      idempotent_replayed: true,
      receipt: r,
      message: 'Proposta já enviada anteriormente (idempotência).',
    })
  }

  // Verificar autorização do usuário na carreira
  const career = $app.findRecordById('careers', careerId)
  if (!career || career.get('user_id') !== userId) {
    throw new ForbiddenError('Acesso negado à carreira.')
  }

  // Carregar estado financeiro da carreira se for a equipe do jogador
  const states = $app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
    cid: careerId,
  })
  if (states.length === 0) {
    throw new NotFoundError('Estado da carreira não encontrado.')
  }
  const state = states[0]
  const currentYear = Number(career.get('current_year') || 2026)

  // Se a proposta é do jogador (managed_team_id), validar teto e caixa
  const isManagedTeam = teamId === career.get('managed_team_id')
  if (isManagedTeam) {
    const cash = Number(state.get('cash_balance') || 0)
    const reservedCash = Number(state.get('reserved_cash') || 0)
    const availableCash = cash - reservedCash

    // O bônus de assinatura precisa de caixa imediato disponível
    if (offeredBonus > 0 && availableCash < offeredBonus) {
      throw new BadRequestError(
        'Saldo em caixa insuficiente para o bônus de assinatura de $' +
          (offeredBonus / 1000000).toFixed(2) +
          'M.',
      )
    }

    // Se o contrato começa na temporada atual, o salário impacta o teto atual
    if (targetStartSeason === currentYear) {
      const capBudget = Number(state.get('cost_cap_budget') || 135000000)
      const capSpent = Number(state.get('cost_cap_spent') || 0)
      const reservedCap = Number(state.get('reserved_cost_cap') || 0)
      const remainingCap = capBudget - (capSpent + reservedCap)

      if (offeredSalary > remainingCap) {
        throw new BadRequestError(
          'O salário oferecido ($' +
            (offeredSalary / 1000000).toFixed(2) +
            'M) excede a margem regulamentar no teto de gastos ($' +
            (remainingCap / 1000000).toFixed(2) +
            'M).',
        )
      }
    }
  }

  // Motor canônico de negociação (DRIVER-NEGOTIATION-01A)
  // REGRA OBRIGATÓRIA: Toda 1ª proposta válida recebe ao menos uma contraproposta (COUNTER_OFFER)
  const roundNum = Number(body.round_number || 1)
  const prevRounds = Array.isArray(body.previous_rounds) ? body.previous_rounds : []
  const baseExpectedSalary = Number(
    body.expected_salary || (offeredSalary > 0 ? offeredSalary : 1000000),
  )

  // ===================================================================
  // REL-01 (25/12/2026) — A RELAÇÃO COM O FUTURO COMPANHEIRO MUDA O PREÇO.
  //
  // "A relação deve entrar NA LÓGICA REAL DE DECISÃO DO PILOTO, não apenas
  //  como alerta visual."
  //
  // COMO: o candidato avalia dividir a garagem com quem JÁ ESTÁ na equipe do
  // jogador. A relação DIRECIONAL dele com esse piloto define um multiplicador
  // sobre a expectativa salarial:
  //   aliado 0.91x (mais barato) · boa 0.94x · tensão 1.09x · rival 1.25x
  //   hostil 1.39x — e, com hostilidade extrema E oferta medíocre, RECUSA.
  //
  // O bloqueio é EXCEPCIONAL e justificado no texto (nunca "recusar toda
  // proposta só por pontuação baixa"): a partir de 1.25x da expectativa, ele
  // engole o orgulho. Isso está em `marketRelationEffect`.
  //
  // Esta rota é a que MANDA (é ela que grava), então a regra tem de viver aqui
  // — colocar só no cliente deixaria a negociação contornável por chamada
  // direta (T20).
  // ===================================================================
  let relationNote = ''
  let relationMultiplier = 1
  let relationBlocked = false
  let relationReason = ''

  try {
    // quem fica na equipe: o outro titular ATIVO da equipe de destino
    const teamContracts = $app.findRecordsByFilter(
      'driver_contracts',
      'career_id = {:cid} && team_id = {:tid} && contract_status = "ACTIVE"',
      '',
      20,
      0,
      { cid: careerId, tid: teamId },
    )
    let companheiroId = ''
    for (const tc of teamContracts) {
      const did = tc.getString('driver_id')
      if (!did || did === driverId) continue
      const role = tc.getString('role')
      if (role !== 'PRIMARY_1' && role !== 'PRIMARY_2') continue
      companheiroId = did
      break
    }

    if (companheiroId) {
      const rels = $app.findRecordsByFilter(
        'driver_relations',
        'career_id = {:cid} && from_driver_id = {:f} && to_driver_id = {:t}',
        '',
        1,
        0,
        { cid: careerId, f: driverId, t: companheiroId },
      )

      let state = 'NEUTRAL'
      if (rels.length > 0) {
        const score = Number(rels[0].get('score') || 50)
        if (score >= 80) state = 'ALLY'
        else if (score >= 65) state = 'GOOD'
        else if (score >= 45) state = 'NEUTRAL'
        else if (score >= 30) state = 'TENSION'
        else if (score >= 15) state = 'RIVALRY'
        else state = 'HOSTILE'
      }

      if (state === 'ALLY') {
        relationMultiplier = 0.91
        relationReason = 'Boa relação com o companheiro de garagem deixa a negociação mais fácil.'
      } else if (state === 'GOOD') {
        relationMultiplier = 0.94
        relationReason = 'Ele vê com bons olhos dividir a equipe com o companheiro atual.'
      } else if (state === 'TENSION') {
        relationMultiplier = 1.09
        relationReason = 'Há ressentimento com o companheiro: ele quer ser compensado por isso.'
      } else if (state === 'RIVALRY') {
        relationMultiplier = 1.25
        relationReason = 'Ele vê o companheiro atual como rival direto e cobra caro para aceitar.'
      } else if (state === 'HOSTILE') {
        relationMultiplier = 1.39
        relationReason =
          'Ele não quer dividir equipe com o companheiro atual em nenhuma condição parecida.'
        // bloqueio excepcional: só se a oferta também não for irrecusável
        const ratioAgora = offeredSalary / Math.max(1, baseExpectedSalary * relationMultiplier)
        if (ratioAgora < 1.0) {
          relationBlocked = true
        }
      }

      if (relationReason) relationNote = relationReason
    }
  } catch (e) {
    // Sem dado de relação: segue o fluxo normal, sem inventar bloqueio.
    relationNote = ''
  }

  if (relationBlocked) {
    return c.json(200, {
      success: true,
      status: 'REJECTED',
      relation_effect: {
        multiplier: relationMultiplier,
        hard_block: true,
        reason: relationNote,
      },
      response_message:
        'O piloto recusou conversar. ' +
        relationNote +
        ' Uma proposta bem acima da expectativa pode mudar a conversa.',
    })
  }

  const expectedSalary = Math.round(baseExpectedSalary * relationMultiplier)
  const ratio = offeredSalary / Math.max(1, expectedSalary)

  let status = 'COUNTER_OFFER'
  let responseMsg = ''
  let counterSalary = 0
  let counterBonus = 0

  if (roundNum === 1) {
    status = 'COUNTER_OFFER'
    if (ratio < 0.65) {
      counterSalary = Math.round(expectedSalary * 0.94)
      counterBonus = offeredBonus > 0 ? offeredBonus : Math.round(expectedSalary * 0.08)
      responseMsg =
        'Tenho interesse em conversar, mas o valor de $' +
        (offeredSalary / 1000000).toFixed(2) +
        'M/ano está abaixo das minhas expectativas. Posso considerar o vínculo por $' +
        (counterSalary / 1000000).toFixed(2) +
        'M anuais.'
    } else if (ratio < 0.95) {
      counterSalary = Math.round(expectedSalary * 1.02)
      counterBonus = Math.max(offeredBonus, Math.round(expectedSalary * 0.05))
      responseMsg =
        'A oportunidade é interessante, mas acredito que meu desempenho vale um ajuste nos termos para $' +
        (counterSalary / 1000000).toFixed(2) +
        'M anuais.'
    } else if (ratio <= 1.2) {
      counterSalary = offeredSalary
      counterBonus = offeredBonus > 0 ? offeredBonus : Math.round(offeredSalary * 0.05)
      responseMsg =
        'Os termos de $' +
        (offeredSalary / 1000000).toFixed(2) +
        'M anuais são bastante satisfatórios. Solicito formalizar com estabilidade e bônus de $' +
        (counterBonus / 1000000).toFixed(2) +
        'M.'
    } else {
      counterSalary = offeredSalary
      counterBonus = offeredBonus
      responseMsg =
        'A proposta salarial de $' +
        (offeredSalary / 1000000).toFixed(2) +
        'M anuais é excelente! Proponho formalizar o compromisso contratual de imediato.'
    }
  } else {
    // Rodadas 2, 3 e 4
    const lastRound = prevRounds.length > 0 ? prevRounds[prevRounds.length - 1] : null
    const prevCounter =
      lastRound && lastRound.counterSalary ? Number(lastRound.counterSalary) : expectedSalary

    if (offeredSalary >= prevCounter * 0.96 || offeredSalary >= expectedSalary * 0.95) {
      status = 'ACCEPTED'
      responseMsg =
        'O piloto aceitou a proposta de $' + (offeredSalary / 1000000).toFixed(2) + 'M/ano!'
    } else if (roundNum < 4) {
      status = 'COUNTER_OFFER'
      const gap = prevCounter - offeredSalary
      counterSalary = Math.round(offeredSalary + gap * 0.5)
      counterBonus = offeredBonus
      responseMsg =
        'Houve um avanço nas conversas. Estou disposto a reduzir a exigência para $' +
        (counterSalary / 1000000).toFixed(2) +
        'M anuais para viabilizar o acordo.'
    } else {
      // 4ª rodada sem consenso
      if (offeredSalary >= expectedSalary * 0.88) {
        status = 'ACCEPTED'
        responseMsg =
          'Considerando o projeto, aceito fechar nesta rodada final por $' +
          (offeredSalary / 1000000).toFixed(2) +
          'M/ano.'
      } else {
        status = 'REJECTED'
        responseMsg = 'O piloto encerrou as negociações após a 4ª rodada sem consenso financeiro.'
      }
    }
  }

  let createdNegRecord = null
  let createdReceipt = null

  $app.runInTransaction((txApp) => {
    // 1. Criar registro em driver_negotiations
    const negCol = txApp.findCollectionByNameOrId('driver_negotiations')
    const neg = new Record(negCol)
    neg.set('career_id', careerId)
    neg.set('user_id', userId)
    neg.set('driver_id', driverId)
    neg.set('team_id', teamId)
    neg.set('season_year', currentYear)
    neg.set('target_role', targetRole)
    neg.set('target_start_season', targetStartSeason)
    neg.set('target_duration_years', targetDurationYears)
    neg.set('offered_salary', offeredSalary)
    neg.set('offered_bonus', offeredBonus)
    neg.set('status', status)
    neg.set('round_number', Number(body.round_number || 1))
    neg.set('driver_response_message', responseMsg)
    neg.set('counter_salary', counterSalary)
    neg.set('counter_bonus', counterBonus)
    neg.set('is_ai_team', isAiTeam)
    neg.set('history', [
      {
        round: Number(body.round_number || 1),
        offeredSalary: offeredSalary,
        offeredBonus: offeredBonus,
        status: status,
        message: responseMsg,
        timestamp: new Date().toISOString(),
      },
    ])
    txApp.save(neg)
    createdNegRecord = neg

    // 2. Se a proposta for aceita imediatamente e houver bônus de assinatura para equipe do jogador, reservar valor
    if (status === 'ACCEPTED' && offeredBonus > 0 && isManagedTeam) {
      const st = txApp.findRecordById('career_state', state.id)
      st.set('reserved_cash', Number(st.get('reserved_cash') || 0) + offeredBonus)
      txApp.save(st)
    }

    // 3. Recibo de idempotência
    const rcCol = txApp.findCollectionByNameOrId('career_receipts')
    const rc = new Record(rcCol)
    rc.set('career_id', careerId)
    rc.set('user_id', userId)
    rc.set('action_type', 'DRIVER_PROPOSAL_SUBMITTED')
    rc.set('idempotency_key', idempotencyKey)
    rc.set('status', 'EXECUTED')
    rc.set('payload', {
      negotiationId: neg.id,
      driverId: driverId,
      teamId: teamId,
      status: status,
      offeredSalary: offeredSalary,
      offeredBonus: offeredBonus,
      targetStartSeason: targetStartSeason,
      timestamp: new Date().toISOString(),
    })
    txApp.save(rc)
    createdReceipt = rc
  })

  return c.json(200, {
    success: true,
    idempotent_replayed: false,
    negotiation: createdNegRecord,
    receipt: createdReceipt,
    status: status,
    driver_response: responseMsg,
    counter_salary: counterSalary,
    counter_bonus: counterBonus,
    // REL-01: a tela precisa explicar POR QUE o preço mudou (ou por que houve
    // recusa), senão o jogador não consegue agir.
    relation_effect: {
      multiplier: relationMultiplier,
      hard_block: false,
      reason: relationNote || null,
      expected_salary_base: Math.round(baseExpectedSalary),
      expected_salary_adjusted: Math.round(expectedSalary),
    },
  })
})

// ============================================================================
// 3. Endpoint de Assinatura Definitiva de Contrato: POST /backend/v1/market/sign
// ============================================================================
routerAdd('POST', '/backend/v1/market/sign', (c) => {
  const authRecord = c.auth
  if (!authRecord) {
    throw new UnauthorizedError('Usuário não autenticado.')
  }
  const userId = authRecord.id

  const body = c.requestInfo().body || {}
  const careerId = body.career_id
  const driverId = body.driver_id
  const teamId = body.team_id
  const role = body.role || 'PRIMARY_1'
  const startSeason = Number(body.start_season)
  const durationYears = Number(body.duration_years || 1)
  const salaryAnnual = Number(body.salary_annual)
  const signingBonus = Number(body.signing_bonus || 0)
  const buyoutClause = Number(body.buyout_clause || Math.round(salaryAnnual * 0.5))
  const idempotencyKey = body.idempotency_key
  const source = body.source || 'PLAYER_SIGNING'

  if (!careerId || !driverId || !teamId || !startSeason || !salaryAnnual) {
    throw new BadRequestError('Parâmetros obrigatórios ausentes.')
  }
  if (!idempotencyKey || idempotencyKey.trim().length < 8) {
    throw new BadRequestError('idempotency_key válida é obrigatória.')
  }

  // Idempotência
  const existingReceipts = $app.findRecordsByFilter(
    'career_receipts',
    'idempotency_key = {:key}',
    '',
    1,
    0,
    { key: idempotencyKey },
  )
  if (existingReceipts.length > 0) {
    const rc = existingReceipts[0]
    return c.json(200, {
      success: true,
      idempotent_replayed: true,
      receipt: rc,
      message: 'Contrato já assinado e formalizado (idempotência).',
    })
  }

  const career = $app.findRecordById('careers', careerId)
  if (!career || career.get('user_id') !== userId) {
    throw new ForbiddenError('Acesso não autorizado.')
  }

  const currentYear = Number(career.get('current_year') || 2026)
  const endSeason = startSeason + durationYears - 1

  // Determinar status do contrato: se startSeason == currentYear -> ACTIVE; se > currentYear -> FUTURE
  const contractStatus = startSeason > currentYear ? 'FUTURE' : 'ACTIVE'

  // Verificar se piloto já possui contrato ativo conflitante para as mesmas temporadas
  if (role === 'PRIMARY_1' || role === 'PRIMARY_2' || role === 'RESERVE') {
    const activeContracts = $app.findRecordsByFilter(
      'driver_contracts',
      'career_id = {:careerId} && driver_id = {:driverId} && (contract_status = "ACTIVE" || contract_status = "FUTURE")',
      '',
      10,
      0,
      { careerId: careerId, driverId: driverId },
    )
    for (let i = 0; i < activeContracts.length; i++) {
      const ac = activeContracts[i]
      const acRole = ac.get('role')
      if (acRole === 'PRIMARY_1' || acRole === 'PRIMARY_2' || acRole === 'RESERVE') {
        const acStart = Number(ac.get('start_season'))
        const acEnd = Number(ac.get('end_season'))
        const overlap = Math.max(startSeason, acStart) <= Math.min(endSeason, acEnd)
        if (overlap) {
          throw new BadRequestError(
            'Conflito Contratual: O piloto ' +
              driverId +
              ' já possui vínculo com ' +
              ac.get('team_id') +
              ' (' +
              acRole +
              ', ' +
              acStart +
              '-' +
              acEnd +
              '). Rescinda o contrato anterior ou assine para período futuro.',
          )
        }
      }
    }

    // APEX-ROSTER-2028-01 — ROSTER-INTEGRITY-01B: validação de VAGA POR EQUIPE.
    // A rota já valida conflito por piloto; aqui impede duplicidade de vaga no
    // servidor: Titular 1, Titular 2 e Reserva são vagas únicas por equipe e
    // temporada. Vaga ocupada = recusa, nunca sobrescrita automática.
    if (role === 'PRIMARY_1' || role === 'PRIMARY_2') {
      const sameSlot = $app.findRecordsByFilter(
        'driver_contracts',
        'career_id = {:careerId} && team_id = {:teamId} && role = {:role} && (contract_status = "ACTIVE" || contract_status = "FUTURE")',
        '',
        10,
        0,
        { careerId: careerId, teamId: teamId, role: role },
      )
      for (let k = 0; k < sameSlot.length; k++) {
        const sc = sameSlot[k]
        const scStart = Number(sc.get('start_season'))
        const scEnd = Number(sc.get('end_season'))
        const overlap = Math.max(startSeason, scStart) <= Math.min(endSeason, scEnd)
        if (overlap) {
          throw new BadRequestError(
            'Limite de Vagas: A vaga ' +
              role +
              ' da equipe ' +
              teamId +
              ' já está ocupada por ' +
              sc.get('driver_id') +
              ' no período ' +
              scStart +
              '-' +
              scEnd +
              '. Cada vaga esportiva comporta exatamente um piloto.',
          )
        }
      }
    }

    // Limite de 1 reserva por equipe
    if (role === 'RESERVE') {
      const activeReserves = $app.findRecordsByFilter(
        'driver_contracts',
        'career_id = {:careerId} && team_id = {:teamId} && role = "RESERVE" && (contract_status = "ACTIVE" || contract_status = "FUTURE")',
        '',
        10,
        0,
        { careerId: careerId, teamId: teamId },
      )
      for (let j = 0; j < activeReserves.length; j++) {
        const ar = activeReserves[j]
        const arStart = Number(ar.get('start_season'))
        const arEnd = Number(ar.get('end_season'))
        const overlap = Math.max(startSeason, arStart) <= Math.min(endSeason, arEnd)
        if (overlap) {
          throw new BadRequestError(
            'Limite de Vagas: A equipe ' +
              teamId +
              ' já possui o piloto reserva ' +
              ar.get('driver_id') +
              ' no período ' +
              arStart +
              '-' +
              arEnd +
              '. Limite: 1 piloto reserva.',
          )
        }
      }
    }
  }

  let createdContractRecord = null
  let updatedStateRecord = null
  let createdReceiptRecord = null

  $app.runInTransaction((txApp) => {
    // 1. Criar novo registro de contrato canônico
    const contractsCol = txApp.findCollectionByNameOrId('driver_contracts')
    const contract = new Record(contractsCol)
    contract.set('career_id', careerId)
    contract.set('user_id', userId)
    contract.set('driver_id', driverId)
    contract.set('team_id', teamId)
    contract.set('role', role)
    contract.set('start_season', startSeason)
    contract.set('end_season', endSeason)
    contract.set('salary_annual', salaryAnnual)
    contract.set('signing_bonus', signingBonus)
    contract.set('buyout_clause', buyoutClause)
    contract.set('contract_status', contractStatus)
    contract.set('source', source)
    contract.set('signed_at', new Date().toISOString())
    txApp.save(contract)
    createdContractRecord = contract

    // 2. Se for equipe gerenciada e o contrato for ACTIVE (para a temporada atual):
    // debitar o signing_bonus do caixa e atualizar contracts_ledger em career_state
    const isManagedTeam = teamId === career.get('managed_team_id')
    if (isManagedTeam) {
      const states = txApp.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
        cid: careerId,
      })
      if (states.length > 0) {
        const st = states[0]
        const cash = Number(st.get('cash_balance') || 0)
        const currentCapSpent = Number(st.get('cost_cap_spent') || 0)

        // Se houver bônus de assinatura, debita imediatamente do caixa
        if (signingBonus > 0) {
          if (cash < signingBonus) {
            throw new BadRequestError('Saldo em caixa insuficiente para o bônus de assinatura.')
          }
          st.set('cash_balance', cash - signingBonus)
          // Signing bonus conta no teto da temporada corrente
          st.set('cost_cap_spent', currentCapSpent + signingBonus)
        }

        // Se o contrato for ACTIVE (temporada corrente), atualiza o slot no contracts_ledger
        if (contractStatus === 'ACTIVE') {
          let ledger = {}
          try {
            ledger = JSON.parse(st.getString('contracts_ledger')) || {}
          } catch (_) {
            ledger = {}
          }
          const slot =
            role === 'PRIMARY_2' ? 'driver2' : role === 'RESERVE' ? 'reserveDriver' : 'driver1'
          ledger[slot] = {
            driverId: driverId,
            salaryAnnual: salaryAnnual,
            durationYears: durationYears,
          }
          st.set('contracts_ledger', ledger)
        }

        txApp.save(st)
        updatedStateRecord = st
      }
    }

    // 3. Atualizar ou criar driver_career_records para manter o estado esportivo do piloto
    const dcrRecords = txApp.findRecordsByFilter(
      'driver_career_records',
      'career_id = {:careerId} && driver_id = {:driverId}',
      '',
      1,
      0,
      { careerId: careerId, driverId: driverId },
    )
    let dcr = null
    const dcrCol = txApp.findCollectionByNameOrId('driver_career_records')
    if (dcrRecords.length > 0) {
      dcr = dcrRecords[0]
    } else {
      dcr = new Record(dcrCol)
      dcr.set('career_id', careerId)
      dcr.set('user_id', userId)
      dcr.set('driver_id', driverId)
      dcr.set('morale', 80)
      dcr.set('reputation', 75)
      dcr.set('career_history', [])
    }

    if (contractStatus === 'ACTIVE') {
      dcr.set('current_team_id', teamId)
      dcr.set('current_role', role)
      dcr.set('active_contract_id', contract.id)
      dcr.set('market_status', 'CONTRACTED')
    } else if (contractStatus === 'FUTURE') {
      dcr.set('future_contract_id', contract.id)
      dcr.set('market_status', 'FUTURE_COMMITTED')
    }

    let hist = []
    try {
      hist = JSON.parse(dcr.getString('career_history')) || []
    } catch (_) {
      hist = []
    }
    hist.push({
      action: contractStatus === 'FUTURE' ? 'SIGNED_FUTURE_CONTRACT' : 'SIGNED_CONTRACT',
      teamId: teamId,
      role: role,
      startSeason: startSeason,
      endSeason: endSeason,
      salaryAnnual: salaryAnnual,
      timestamp: new Date().toISOString(),
    })
    dcr.set('career_history', hist)
    txApp.save(dcr)

    // 4. Recibo de idempotência
    const rcCol = txApp.findCollectionByNameOrId('career_receipts')
    const rc = new Record(rcCol)
    rc.set('career_id', careerId)
    rc.set('user_id', userId)
    rc.set('action_type', 'DRIVER_CONTRACT_SIGNED')
    rc.set('idempotency_key', idempotencyKey)
    rc.set('status', 'EXECUTED')
    rc.set('payload', {
      contractId: contract.id,
      driverId: driverId,
      teamId: teamId,
      role: role,
      contractStatus: contractStatus,
      startSeason: startSeason,
      endSeason: endSeason,
      salaryAnnual: salaryAnnual,
      signingBonus: signingBonus,
      timestamp: new Date().toISOString(),
    })
    txApp.save(rc)
    createdReceiptRecord = rc
  })

  return c.json(200, {
    success: true,
    idempotent_replayed: false,
    contract: createdContractRecord,
    state: updatedStateRecord,
    receipt: createdReceiptRecord,
    message:
      contractStatus === 'FUTURE'
        ? 'Contrato futuro firmado com sucesso (vínculo iniciará na temporada ' + startSeason + ').'
        : 'Contrato ativo firmado com sucesso.',
  })
})

// ============================================================================
// 4. Endpoint de Rescisão de Contrato: POST /backend/v1/market/terminate
// ============================================================================
routerAdd('POST', '/backend/v1/market/terminate', (c) => {
  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id

  const body = c.requestInfo().body || {}
  const contractId = body.contract_id
  const reason = body.reason || 'MUTUAL_AGREEMENT'
  const idempotencyKey = body.idempotency_key

  if (!contractId || !idempotencyKey) {
    throw new BadRequestError('contract_id e idempotency_key são obrigatórios.')
  }

  // Idempotência
  const existing = $app.findRecordsByFilter(
    'career_receipts',
    'idempotency_key = {:key}',
    '',
    1,
    0,
    { key: idempotencyKey },
  )
  if (existing.length > 0) {
    return c.json(200, {
      success: true,
      idempotent_replayed: true,
      message: 'Rescisão já processada.',
    })
  }

  const contract = $app.findRecordById('driver_contracts', contractId)
  if (!contract || contract.get('user_id') !== userId) {
    throw new ForbiddenError('Acesso não autorizado ao contrato.')
  }

  const careerId = contract.get('career_id')
  const driverId = contract.get('driver_id')
  const teamId = contract.get('team_id')
  const buyout = Number(contract.get('buyout_clause') || 0)

  $app.runInTransaction((txApp) => {
    // Atualizar status do contrato para TERMINATED (preservando histórico integralmente)
    contract.set('contract_status', 'TERMINATED')
    contract.set('terminated_at', new Date().toISOString())
    contract.set('termination_reason', reason)
    txApp.save(contract)

    // Se for equipe do jogador, pagar multa rescisória (se aplicável)
    const career = txApp.findRecordById('careers', careerId)
    if (career && career.get('managed_team_id') === teamId && buyout > 0) {
      const states = txApp.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
        cid: careerId,
      })
      if (states.length > 0) {
        const st = states[0]
        const cash = Number(st.get('cash_balance') || 0)
        if (cash < buyout) {
          throw new BadRequestError(
            'Saldo insuficiente para pagar a multa rescisória de $' +
              (buyout / 1000000).toFixed(2) +
              'M.',
          )
        }
        st.set('cash_balance', cash - buyout)
        txApp.save(st)
      }
    }

    // Atualizar driver_career_records para FREE_AGENT
    const dcrList = txApp.findRecordsByFilter(
      'driver_career_records',
      'career_id = {:cid} && driver_id = {:did}',
      '',
      1,
      0,
      { cid: careerId, did: driverId },
    )
    if (dcrList.length > 0) {
      const dcr = dcrList[0]
      if (dcr.get('active_contract_id') === contractId) {
        dcr.set('current_team_id', '')
        dcr.set('current_role', '')
        dcr.set('active_contract_id', '')
        dcr.set('market_status', 'FREE_AGENT')
      } else if (dcr.get('future_contract_id') === contractId) {
        dcr.set('future_contract_id', '')
      }
      txApp.save(dcr)
    }

    // Recibo
    const rcCol = txApp.findCollectionByNameOrId('career_receipts')
    const rc = new Record(rcCol)
    rc.set('career_id', careerId)
    rc.set('user_id', userId)
    rc.set('action_type', 'DRIVER_CONTRACT_TERMINATED')
    rc.set('idempotency_key', idempotencyKey)
    rc.set('status', 'EXECUTED')
    rc.set('payload', {
      contractId: contractId,
      driverId: driverId,
      teamId: teamId,
      buyoutPaid: buyout,
      reason: reason,
      timestamp: new Date().toISOString(),
    })
    txApp.save(rc)
  })

  return c.json(200, {
    success: true,
    message: 'Contrato rescindido com sucesso. Histórico preservado.',
  })
})

// ============================================================================
// 5. Endpoint de Virada de Temporada para Pilotos: POST /backend/v1/market/apply-season-transition
// Converte contratos FUTURE da nova temporada em ACTIVE e encerra contratos expirados.
// Idempotente via career_receipts.
// ============================================================================
routerAdd('POST', '/backend/v1/market/apply-season-transition', (c) => {
  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id

  const body = c.requestInfo().body || {}
  const careerId = body.career_id
  const targetYear = Number(body.target_year)
  const idempotencyKey = body.idempotency_key

  if (!careerId || !targetYear || !idempotencyKey) {
    throw new BadRequestError('career_id, target_year e idempotency_key são obrigatórios.')
  }

  // Idempotência
  const existing = $app.findRecordsByFilter(
    'career_receipts',
    'idempotency_key = {:key}',
    '',
    1,
    0,
    { key: idempotencyKey },
  )
  if (existing.length > 0) {
    return c.json(200, {
      success: true,
      idempotent_replayed: true,
      message: 'Transição contratual já processada para este ano.',
    })
  }

  let activatedCount = 0
  let expiredCount = 0

  $app.runInTransaction((txApp) => {
    // 1. Encerrar contratos com end_season < targetYear que ainda estejam ACTIVE -> EXPIRED
    const activeList = txApp.findRecordsByFilter(
      'driver_contracts',
      'career_id = {:cid} && contract_status = "ACTIVE"',
      '',
      300,
      0,
      { cid: careerId },
    )
    for (let i = 0; i < activeList.length; i++) {
      const ac = activeList[i]
      const endYear = Number(ac.get('end_season'))
      if (endYear < targetYear) {
        ac.set('contract_status', 'EXPIRED')
        txApp.save(ac)
        expiredCount++

        // Liberar status no dcr
        const did = ac.get('driver_id')
        const dcrs = txApp.findRecordsByFilter(
          'driver_career_records',
          'career_id = {:cid} && driver_id = {:did}',
          '',
          1,
          0,
          { cid: careerId, did: did },
        )
        if (dcrs.length > 0) {
          const dcr = dcrs[0]
          if (dcr.get('active_contract_id') === ac.id) {
            dcr.set('current_team_id', '')
            dcr.set('current_role', '')
            dcr.set('active_contract_id', '')
            dcr.set('market_status', 'FREE_AGENT')
            txApp.save(dcr)
          }
        }
      }
    }

    // 2. Ativar contratos FUTURE que iniciam em targetYear -> ACTIVE
    const futureList = txApp.findRecordsByFilter(
      'driver_contracts',
      'career_id = {:cid} && contract_status = "FUTURE" && start_season <= {:tyear}',
      '',
      150,
      0,
      { cid: careerId, tyear: targetYear },
    )
    for (let j = 0; j < futureList.length; j++) {
      const fc = futureList[j]
      fc.set('contract_status', 'ACTIVE')
      txApp.save(fc)
      activatedCount++

      const did = fc.get('driver_id')
      const dcrs = txApp.findRecordsByFilter(
        'driver_career_records',
        'career_id = {:cid} && driver_id = {:did}',
        '',
        1,
        0,
        { cid: careerId, did: did },
      )
      if (dcrs.length > 0) {
        const dcr = dcrs[0]
        dcr.set('current_team_id', fc.get('team_id'))
        dcr.set('current_role', fc.get('role'))
        dcr.set('active_contract_id', fc.id)
        dcr.set('future_contract_id', '')
        dcr.set('market_status', 'CONTRACTED')
        txApp.save(dcr)
      }
    }

    // Recibo
    const rcCol = txApp.findCollectionByNameOrId('career_receipts')
    const rc = new Record(rcCol)
    rc.set('career_id', careerId)
    rc.set('user_id', userId)
    rc.set('action_type', 'DRIVER_SEASON_TRANSITION_APPLIED')
    rc.set('idempotency_key', idempotencyKey)
    rc.set('status', 'EXECUTED')
    rc.set('payload', {
      targetYear: targetYear,
      activatedCount: activatedCount,
      expiredCount: expiredCount,
      timestamp: new Date().toISOString(),
    })
    txApp.save(rc)
  })

  return c.json(200, {
    success: true,
    activated_contracts: activatedCount,
    expired_contracts: expiredCount,
    message: 'Transição de contratos concluída com sucesso.',
  })
})

// ============================================================================
// 6. Endpoint de Reparo de Escalação: POST /backend/v1/career/repair-driver-lineup
// LINEUP-REPAIR-01: Restaura titular Bortoleto no Carro 1, move Emma para Reserva
// e libera Pietro Fittipaldi na Audi (team_0006). Idempotente via career_receipts.
// ============================================================================
routerAdd('POST', '/backend/v1/career/repair-driver-lineup', (c) => {
  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id

  const body = c.requestInfo().body || {}
  const careerId = body.career_id
  const teamId = body.team_id || 'team_0006'
  const idempotencyKey =
    body.idempotency_key || 'LINEUP_REPAIR_' + careerId + '_' + teamId + '_2026_R7'

  if (!careerId) {
    throw new BadRequestError('career_id é obrigatório.')
  }

  // 1. Validar propriedade da carreira
  const career = $app.findRecordById('careers', careerId)
  if (!career || career.get('user_id') !== userId) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }
  if (career.get('managed_team_id') !== teamId) {
    throw new BadRequestError('Equipe não corresponde à equipe gerenciada do usuário.')
  }

  // 2. Verificar idempotência via career_receipts
  const existingReceipts = $app.findRecordsByFilter(
    'career_receipts',
    'idempotency_key = {:key}',
    '',
    1,
    0,
    { key: idempotencyKey },
  )
  if (existingReceipts.length > 0) {
    return c.json(200, {
      success: true,
      code: 'ALREADY_REPAIRED',
      idempotent_replayed: true,
      message: 'Escalação já foi corrigida anteriormente para esta equipe.',
      lineup: {
        car1: { driverId: 'pil_0009', role: 'PRIMARY_1', name: 'Gabriel Bortoleto' },
        car2: { driverId: 'pil_0038', role: 'PRIMARY_2', name: 'Nico Hülkenberg' },
        reserve: { driverId: 'pil_0026', role: 'RESERVE', name: 'Emma Felbermayr' },
      },
    })
  }

  let emmaPrimaryTerminatedId = ''
  let pietroReserveTerminatedId = ''
  let emmaNewReserveContractId = ''
  let bortoletoContractId = 'fluvxni3umj5zax'

  $app.runInTransaction((txApp) => {
    // a. Terminar contrato PRIMARY_1 da Emma ('gdgnufgw7kc2n2r' ou contrato ativo PRIMARY_1 dela)
    const emmaContracts = txApp.findRecordsByFilter(
      'driver_contracts',
      'career_id = {:cid} && team_id = {:tid} && driver_id = "pil_0026" && role = "PRIMARY_1" && contract_status = "ACTIVE"',
      '',
      5,
      0,
      { cid: careerId, tid: teamId },
    )
    for (let i = 0; i < emmaContracts.length; i++) {
      const ec = emmaContracts[i]
      ec.set('contract_status', 'TERMINATED')
      ec.set('terminated_at', new Date().toISOString())
      ec.set('termination_reason', 'CORRECAO_ESCALACAO')
      txApp.save(ec)
      emmaPrimaryTerminatedId = ec.id
    }

    // b. Terminar contrato RESERVE do Pietro ('jjv4ch7oovgln23' ou contrato ativo RESERVE dele)
    const pietroContracts = txApp.findRecordsByFilter(
      'driver_contracts',
      'career_id = {:cid} && team_id = {:tid} && driver_id = "pil_0028" && role = "RESERVE" && contract_status = "ACTIVE"',
      '',
      5,
      0,
      { cid: careerId, tid: teamId },
    )
    for (let j = 0; j < pietroContracts.length; j++) {
      const pc = pietroContracts[j]
      pc.set('contract_status', 'TERMINATED')
      pc.set('terminated_at', new Date().toISOString())
      pc.set('termination_reason', 'CORRECAO_ESCALACAO')
      txApp.save(pc)
      pietroReserveTerminatedId = pc.id
    }

    // Atualizar driver_career_record do Pietro para FREE_AGENT
    const pietroDcrs = txApp.findRecordsByFilter(
      'driver_career_records',
      'career_id = {:cid} && driver_id = "pil_0028"',
      '',
      1,
      0,
      { cid: careerId },
    )
    if (pietroDcrs.length > 0) {
      const pdcr = pietroDcrs[0]
      pdcr.set('current_team_id', '')
      pdcr.set('current_role', '')
      pdcr.set('active_contract_id', '')
      pdcr.set('market_status', 'FREE_AGENT')

      let pHist = []
      try {
        pHist = JSON.parse(pdcr.getString('career_history')) || []
      } catch (_) {
        pHist = []
      }
      pHist.push({
        action: 'RELEASED_TEAM',
        teamId: teamId,
        role: 'RESERVE',
        reason: 'CORRECAO_ESCALACAO',
        timestamp: new Date().toISOString(),
      })
      pdcr.set('career_history', pHist)
      txApp.save(pdcr)
    }

    // c. Criar novo contrato RESERVE da Emma em team_0006 (2026-2027) com termos padrão
    const contractsCol = txApp.findCollectionByNameOrId('driver_contracts')
    const emmaNewReserve = new Record(contractsCol)
    emmaNewReserve.set('career_id', careerId)
    emmaNewReserve.set('user_id', userId)
    emmaNewReserve.set('driver_id', 'pil_0026')
    emmaNewReserve.set('team_id', teamId)
    emmaNewReserve.set('role', 'RESERVE')
    emmaNewReserve.set('start_season', 2026)
    emmaNewReserve.set('end_season', 2027)
    emmaNewReserve.set('salary_annual', 3368960)
    emmaNewReserve.set('signing_bonus', 0)
    emmaNewReserve.set('buyout_clause', 1684480)
    emmaNewReserve.set('contract_status', 'ACTIVE')
    emmaNewReserve.set('source', 'PLAYER_SIGNING')
    emmaNewReserve.set('signed_at', new Date().toISOString())
    txApp.save(emmaNewReserve)
    emmaNewReserveContractId = emmaNewReserve.id

    // Atualizar driver_career_record da Emma para RESERVE
    const emmaDcrs = txApp.findRecordsByFilter(
      'driver_career_records',
      'career_id = {:cid} && driver_id = "pil_0026"',
      '',
      1,
      0,
      { cid: careerId },
    )
    if (emmaDcrs.length > 0) {
      const edcr = emmaDcrs[0]
      edcr.set('current_team_id', teamId)
      edcr.set('current_role', 'RESERVE')
      edcr.set('active_contract_id', emmaNewReserveContractId)
      edcr.set('market_status', 'CONTRACTED')

      let eHist = []
      try {
        eHist = JSON.parse(edcr.getString('career_history')) || []
      } catch (_) {
        eHist = []
      }
      eHist.push({
        action: 'SIGNED_CONTRACT',
        teamId: teamId,
        role: 'RESERVE',
        startSeason: 2026,
        endSeason: 2027,
        salaryAnnual: 3368960,
        reason: 'CORRECAO_ESCALACAO',
        timestamp: new Date().toISOString(),
      })
      edcr.set('career_history', eHist)
      txApp.save(edcr)
    }

    // d. Bortoleto: assegurar contrato fluvxni3umj5zax como ACTIVE PRIMARY_1
    const bortoletoContracts = txApp.findRecordsByFilter(
      'driver_contracts',
      'career_id = {:cid} && team_id = {:tid} && driver_id = "pil_0009" && role = "PRIMARY_1"',
      '',
      1,
      0,
      { cid: careerId, tid: teamId },
    )
    if (bortoletoContracts.length > 0) {
      const bc = bortoletoContracts[0]
      bc.set('contract_status', 'ACTIVE')
      txApp.save(bc)
      bortoletoContractId = bc.id
    }

    // e. Sincronizar career_state.contracts_ledger
    const states = txApp.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
      cid: careerId,
    })
    if (states.length > 0) {
      const st = states[0]
      let ledger = {}
      try {
        const raw = st.get('contracts_ledger')
        if (raw) ledger = JSON.parse(JSON.stringify(raw)) || {}
      } catch (_) {
        ledger = {}
      }

      ledger.driver1 = {
        driverId: 'pil_0009',
        salaryAnnual: 13280000,
        durationYears: 2,
      }
      ledger.driver2 = {
        driverId: 'pil_0038',
        salaryAnnual: 12180000,
        durationYears: 1,
      }
      ledger.reserveDriver = {
        driverId: 'pil_0026',
        salaryAnnual: 3368960,
        durationYears: 2,
      }

      st.set('contracts_ledger', ledger)
      txApp.save(st)
    }

    // f. Car_components: se algum componente do Carro 1 apontar para Emma ou Pietro, apontar para Bortoleto
    const components = txApp.findRecordsByFilter(
      'car_components',
      'career_id = {:cid} && team_id = {:tid} && car_index = 1',
      '',
      50,
      0,
      { cid: careerId, tid: teamId },
    )
    for (let k = 0; k < components.length; k++) {
      const cmp = components[k]
      const currentDriver = cmp.getString('driver_id')
      if (currentDriver === 'pil_0026' || currentDriver === 'pil_0028') {
        cmp.set('driver_id', 'pil_0009')
        txApp.save(cmp)
      }
    }

    // g. Weekend state / season_events da R7: se houver resultados residuais ou escalação com Emma no carro 1, resetar
    const r7Events = txApp.findRecordsByFilter(
      'season_events',
      'career_id = {:cid} && round = 7',
      '',
      1,
      0,
      { cid: careerId },
    )
    if (r7Events.length > 0) {
      const ev = r7Events[0]
      let evResults = {}
      try {
        const rawRes = ev.get('results')
        if (rawRes) evResults = JSON.parse(JSON.stringify(rawRes)) || {}
      } catch (_) {
        evResults = {}
      }
      if (evResults.tl1ReserveAssignment) {
        delete evResults.tl1ReserveAssignment
        ev.set('results', evResults)
        txApp.save(ev)
      }
    }

    // h. Registrar recibo canônico de idempotência
    const rcCol = txApp.findCollectionByNameOrId('career_receipts')
    const rc = new Record(rcCol)
    rc.set('career_id', careerId)
    rc.set('user_id', userId)
    rc.set('action_type', 'LINEUP_REPAIR')
    rc.set('idempotency_key', idempotencyKey)
    rc.set('status', 'EXECUTED')
    rc.set('payload', {
      teamId: teamId,
      car1DriverId: 'pil_0009',
      car2DriverId: 'pil_0038',
      reserveDriverId: 'pil_0026',
      emmaTerminatedContractId: emmaPrimaryTerminatedId,
      pietroTerminatedContractId: pietroReserveTerminatedId,
      emmaNewReserveContractId: emmaNewReserveContractId,
      bortoletoContractId: bortoletoContractId,
      timestamp: new Date().toISOString(),
    })
    txApp.save(rc)
  })

  return c.json(200, {
    success: true,
    code: 'REPAIR_APPLIED',
    idempotent_replayed: false,
    message:
      'Escalação da Audi reparada com sucesso! Gabriel Bortoleto titular no Carro 1, Emma Felbermayr como piloto reserva e Pietro Fittipaldi liberado.',
    lineup: {
      car1: { driverId: 'pil_0009', role: 'PRIMARY_1', name: 'Gabriel Bortoleto' },
      car2: { driverId: 'pil_0038', role: 'PRIMARY_2', name: 'Nico Hülkenberg' },
      reserve: { driverId: 'pil_0026', role: 'RESERVE', name: 'Emma Felbermayr' },
    },
    terminated_contracts: [emmaPrimaryTerminatedId, pietroReserveTerminatedId].filter(Boolean),
    new_reserve_contract_id: emmaNewReserveContractId,
  })
})
