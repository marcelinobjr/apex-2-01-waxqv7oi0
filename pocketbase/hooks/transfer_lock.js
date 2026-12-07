/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — TRANSFER-LOCK-01 (07/12/2026)
 * =========================================================================
 * TRAVA DE TRANSFERÊNCIA DURANTE O FIM DE SEMANA — PONTO COMUM.
 *
 * DECISÃO DO DONO, textual:
 *   1) "desde o primeiro treino" → a trava começa no TL1, não na classificação;
 *   2) "só no gp seguinte"      → quem assina com o fim de semana em andamento
 *                                 só sobe no carro no GP SEGUINTE.
 *
 * PROBLEMA: "um piloto qualifica e não corre" — inconsistência entre a
 * classificação e o grid da corrida.
 *
 * POR QUE ESTE ARQUIVO EXISTE (e não guardas espalhadas nas rotas):
 * A regra já existia em /commissioner/swap, mas a brecha foi medida no código:
 *   - POST /market/sign      → sem guarda nenhuma;
 *   - POST /market/terminate → sem guarda nenhuma;
 *   - aiDriverMarketService / midSeasonContractWindow → assinam por
 *     `createContractRecordDirectly`, que grava DIRETO na coleção e NUNCA passa
 *     por /market/sign. Travar só as rotas deixaria a IA livre durante o GP.
 * O contrato nasce em `driver_contracts` em QUALQUER caminho: o hook de coleção
 * é o único ponto que todos atravessam. As guardas nas rotas continuam (defesa
 * em profundidade + mensagem específica), mas a GARANTIA mora aqui.
 *
 * ESCOPO DELIBERADO — O QUE NÃO É BLOQUEADO:
 *   - Substituição por LESÃO (injuryLineupService): indisponibilidade física,
 *     não transferência. Bloquear travaria corridas reais.
 *   - Contratos FUTURE (start_season > temporada corrente): entram na temporada
 *     seguinte, não mexem no grid deste GP.
 *   - RESERVE / ACADEMY: não sobem no carro titular.
 *   - COMPLETED com fechamento confirmado (histórico) e SCHEDULED limpo (GP
 *     futuro, nenhuma sessão rodada) não bloqueiam.
 *
 * JSVM: constantes/funções DENTRO dos callbacks (top-level não é acessível em
 * runtime) e SEMPRE com `e.next()` — um hook de record que não chama `e.next()`
 * mata os handlers seguintes e o realtime.
 */

/* ====================================================================== */
/* NÚCLEO DA REGRA — compartilhado pelos hooks de criação e de update.     */
/* ====================================================================== */

/**
 * Lê `results` de season_events tolerando objeto pronto, string JSON ou bytes
 * (o JSVM entrega os três). Devolve `null` quando ilegível — e ilegível NÃO
 * libera a operação: bloqueia com erro explícito.
 */
function lerResultsDoEvento(bruto) {
  if (bruto === null || bruto === undefined) return {}
  if (typeof bruto === 'object' && bruto.length === undefined) return bruto
  if (typeof bruto === 'object' && bruto.length === 0) return {}
  var txt = ''
  if (typeof bruto === 'string') {
    txt = bruto
  } else if (typeof bruto === 'object' && typeof bruto[0] === 'number') {
    var parts = []
    for (var b = 0; b < bruto.length; b++) parts.push(String.fromCharCode(bruto[b]))
    txt = parts.join('')
  }
  if (!txt) return {}
  try {
    return JSON.parse(txt) || {}
  } catch (err) {
    return null
  }
}

/**
 * Etapa on-track já iniciada?
 * TL1/TL2/TL3, Q1-Q3, SQ1-SQ3, Sprint, GridSprint, Corrida, Podium, Strategy.
 * 'GRID' e 'SCHEDULED' significam "nenhuma sessão rodada" — NÃO bloqueiam.
 * Mesma semântica de isWeekendStartedStage() em commissionerSwapCore.ts.
 */
function etapaIniciada(stage) {
  var s = String(stage || '').toUpperCase()
  return s !== '' && s !== 'GRID' && s !== 'SCHEDULED'
}

/**
 * O fim de semana está em andamento nesta carreira?
 * Devolve `{ locked: bool, motivo: string }` — nunca lança por estado normal.
 */
function avaliarTravaDoFimDeSemana(app, careerId) {
  var EVENT_IN_PROGRESS_STATUS = ['IN_PROGRESS', 'IN_PROGRESS_LOCKED', 'LOCKED']
  var EVENT_CLOSURE_PENDING_STATUS = ['RECOVERABLE', 'HOMOLOGATED', 'FINALIZED']
  var SESSION_STARTED_KEYS = [
    'interactiveSessionState',
    'sprintInteractiveState',
    'weekendProgress',
  ]

  var events = []
  try {
    events = app.findRecordsByFilter('season_events', 'career_id = {:careerId}', 'round', 200, 0, {
      careerId: careerId,
    })
  } catch (err) {
    // Sem calendário legível não operamos às cegas.
    return {
      locked: true,
      motivo:
        'Não foi possível verificar o estado do fim de semana. ' +
        'A transferência é bloqueada por segurança.',
    }
  }

  for (var i = 0; i < events.length; i++) {
    var ev = events[i]
    var status = String(ev.get('status') || '').toUpperCase()
    var results = lerResultsDoEvento(ev.get('results'))

    if (results === null) {
      return {
        locked: true,
        motivo:
          'Estado da temporada ilegível (results do GP com formato inválido). ' +
          'A transferência é bloqueada por segurança.',
      }
    }

    // a) Sessão em andamento neste evento.
    if (EVENT_IN_PROGRESS_STATUS.indexOf(status) >= 0) {
      return {
        locked: true,
        motivo:
          'O GP está em andamento (' +
          status +
          '). ' +
          'Pilotos contratados agora só sobem no carro no GP seguinte.',
      }
    }

    if (status === 'SCHEDULED') {
      var wp = results.weekendProgress
      if (wp && typeof wp === 'object') {
        var stage = String(wp.currentStage || '')
        if (etapaIniciada(stage)) {
          return {
            locked: true,
            motivo:
              'O fim de semana já começou (' +
              stage +
              '). ' +
              'Pilotos contratados agora só sobem no carro no GP seguinte.',
          }
        }
        // Nenhuma sessão on-track: permitido para este evento.
        continue
      }
      for (var k = 0; k < SESSION_STARTED_KEYS.length; k++) {
        if (results[SESSION_STARTED_KEYS[k]]) {
          return {
            locked: true,
            motivo:
              'O fim de semana já começou (' +
              SESSION_STARTED_KEYS[k] +
              '). ' +
              'Pilotos contratados agora só sobem no carro no GP seguinte.',
          }
        }
      }
    }

    // b) Fechamento pendente.
    if (EVENT_CLOSURE_PENDING_STATUS.indexOf(status) >= 0) {
      return {
        locked: true,
        motivo: 'O fechamento da etapa está pendente (' + status + '). ' + 'Aguarde a homologação.',
      }
    }

    if (status === 'COMPLETED') {
      var homologado = results.homologatedResult || results.homologatedSprintResult || null
      if (!homologado) {
        return {
          locked: true,
          motivo:
            'O fechamento da última etapa está incompleto. ' +
            'Aguarde a homologação antes de transferir.',
        }
      }
    }
  }

  return { locked: false, motivo: '' }
}

/**
 * O contrato que está sendo gravado pode alterar quem corre neste GP?
 *
 * Só interessa contrato ATIVO, da temporada corrente, com papel de titular.
 * FUTURE (temporada seguinte), RESERVE e ACADEMY não mexem na escalação de
 * corrida e por isso não entram na trava.
 */
function contratoAfetaEscalacao(record, temporadaCorrente) {
  var status = String(record.getString('contract_status') || 'ACTIVE').toUpperCase()
  if (status !== 'ACTIVE') return false
  var papel = String(record.getString('role') || '').toUpperCase()
  if (papel !== 'PRIMARY_1' && papel !== 'PRIMARY_2') return false
  var inicio = Number(record.getInt('start_season') || 0)
  var fim = Number(record.getInt('end_season') || 0)
  if (inicio > temporadaCorrente) return false // contrato futuro
  if (fim > 0 && fim < temporadaCorrente) return false // já encerrado
  return true
}

/* ====================================================================== */
/* HOOK 1 — Criação de contrato (cobre /market/sign, IA e mercado interno) */
/* ====================================================================== */

onRecordCreateRequest((e) => {
  var record = e.record
  var careerId = record.getString('career_id')
  if (!careerId) {
    e.next()
    return
  }

  var temporadaCorrente = 0
  try {
    var career = e.app.findRecordById('careers', careerId)
    temporadaCorrente = Number(career.get('current_year') || 0)
  } catch (err) {
    // Carreira inexistente: integridade é competência de outro hook.
    e.next()
    return
  }
  if (!temporadaCorrente) {
    e.next()
    return
  }

  // Só bloqueia o que realmente mexe na escalação deste GP.
  if (!contratoAfetaEscalacao(record, temporadaCorrente)) {
    e.next()
    return
  }

  var veredito = avaliarTravaDoFimDeSemana(e.app, careerId)
  if (veredito.locked) {
    throw new BadRequestError('Transferência bloqueada: ' + veredito.motivo)
  }

  e.next()
}, 'driver_contracts')

/* ====================================================================== */
/* HOOK 2 — Alteração de contrato (troca de piloto, rescisão, promoção)    */
/* ====================================================================== */

onRecordUpdateRequest((e) => {
  var record = e.record
  var careerId = record.getString('career_id')
  if (!careerId) {
    e.next()
    return
  }

  var temporadaCorrente = 0
  try {
    var career = e.app.findRecordById('careers', careerId)
    temporadaCorrente = Number(career.get('current_year') || 0)
  } catch (err) {
    e.next()
    return
  }
  if (!temporadaCorrente) {
    e.next()
    return
  }

  // Uma promoção RESERVE→PRIMARY ou uma rescisão mudam quem corre. O estado
  // final pode não "afetar escalação" (ex.: virou TERMINATED), por isso
  // avaliamos as DUAS pontas: antes e depois.
  var afetaAgora = contratoAfetaEscalacao(record, temporadaCorrente)
  var afetaAntes = false
  try {
    var original = e.app.findRecordById('driver_contracts', record.id)
    afetaAntes = contratoAfetaEscalacao(original, temporadaCorrente)
  } catch (err) {
    afetaAntes = afetaAgora
  }

  if (!afetaAgora && !afetaAntes) {
    e.next()
    return
  }

  var veredito = avaliarTravaDoFimDeSemana(e.app, careerId)
  if (veredito.locked) {
    throw new BadRequestError('Transferência bloqueada: ' + veredito.motivo)
  }

  e.next()
}, 'driver_contracts')
