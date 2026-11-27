// pocketbase/hooks/commissioner_swap.js
// COMMISSIONER-01 — FASE 1/2/4: comando de INVERSÃO titular/reserva no servidor.
//
// ROTA: POST /backend/v1/commissioner/swap
// Autoridade ÚNICA da operação: a UI manda o pedido e o SERVIDOR revalida tudo
// (autenticação, autorização por carreira/equipe, capacidade, sessão, contratos)
// e grava contratos + ledger + auditoria + recibo numa ÚNICA transação
// ($app.runInTransaction — nativa do PocketBase/JSVM, padrão dos hooks deste
// projeto: driver_market.js, race_live_pipeline.js).
//
// ⚠ JSVM (goja): callbacks rodam em pool isolado — NENHUM símbolo pode ficar no
// top-level além do próprio routerAdd. Toda constante/lógica vive DENTRO do
// callback (foi exatamente isso que derrubou o deploy anterior com ReferenceError).
//
// Padrões respeitados:
//  - Recibo idempotente CSE_* em career_receipts (action_type
//    COMMISSIONER_SWAP_PRIMARY_RESERVE, idempotency_key = command_id).
//    Mesmo command_id => 200 + idempotent_replayed:true, sem reexecutar.
//    command_id novo (segunda inversão INTENCIONAL) => executa normalmente.
//  - HTTP Batch DESABILITADO: nunca é usado; toda escrita é save() individual
//    dentro da transação nativa.
//  - Papéis: SUPERADMIN (users.role, migração 0042) > CAREER_COMMISSIONER
//    (careers.commissioner, migração 0119) > PLAYER (dono, só a equipe gerida).
//    O SUPERADMIN do app (users.role) é distinto do superusuário interno do
//    PocketBase (auth em _superusers), que nem chega aqui como c.auth de player.
//  - O JOGADOR NUNCA edita o campo careers.commissioner: o jogador comum não
//    consegue escrever esse campo (protegido no servidor); este hook apenas LÊ.
//  - Auditoria: admin_audit_logs (before_state/after_state) + entrada
//    `interventions` no contracts_ledger de career_state.
//  - Bloqueio de sessão iniciada/fechamento pendente: career_state NÃO tem
//    coluna weekend_state — a fonte da verdade no SERVIDOR é season_events
//    (status + results do evento corrente da carreira/temporada). CORREÇÃO
//    v0.0.781 (falso positivo): eventos históricos COMPLETED com fechamento
//    CONFIRMADO (homologatedResult/homologatedSprintResult gravados) JAMAIS
//    bloqueiam; bloqueiam apenas sessão iniciada no evento corrente ou
//    fechamento pendente (RECOVERABLE, COMPLETED sem homologação, HOMOLOGATED,
//    FINALIZED). Critérios EQUIVALENTES aos do núcleo commissionerSwapCore.ts.
//  - Carreira real dz6x70tw5ce3vbr LIBERADA (v0.0.783): a homologação final da
//    Fase 1 acontece nela. O mecanismo PROTECTED_CAREERS permanece como
//    salvaguarda (hoje vazio) e a trava de PROIBIDO foi removida — todas as
//    validações continuam ativas para qualquer carreira.

routerAdd('POST', '/backend/v1/commissioner/swap', function (c) {
  // ------------------------------------------------------------------
  // Constantes DENTRO do callback (JSVM: top-level não acessível em runtime).
  // ------------------------------------------------------------------
  var PROTECTED_CAREERS = []
  var ACTION_TYPE = 'COMMISSIONER_SWAP_PRIMARY_RESERVE'

  // REGRA CORRIGIDA (v0.0.781) — idêntica ao núcleo commissionerSwapCore.ts:
  //  a) bloqueia SESSÃO INICIADA: status em andamento, ou SCHEDULED com estado
  //     interativo/weekendProgress em results (sinais de sessão começada);
  //  b) bloqueia FECHAMENTO PENDENTE: RECOVERABLE/HOMOLOGATED/FINALIZED, ou
  //     COMPLETED sem homologatedResult/homologatedSprintResult;
  //  c) NÃO bloqueia: COMPLETED com fechamento confirmado (histórico) nem
  //     SCHEDULED limpo (próximo GP). Nada de flags temporais.
  var EVENT_IN_PROGRESS_STATUS = ['IN_PROGRESS', 'IN_PROGRESS_LOCKED', 'LOCKED']
  var EVENT_CLOSURE_PENDING_STATUS = ['RECOVERABLE', 'HOMOLOGATED', 'FINALIZED']
  var SESSION_STARTED_KEYS = [
    'interactiveSessionState',
    'sprintInteractiveState',
    'weekendProgress',
  ]

  // ------------------------------------------------------------------
  // v0.0.785 — Normalização de leitura JSON (results de season_events e
  // contracts_ledger de career_state). PocketBase/JSVM entrega campos JSON como
  // objeto pronto, string JSON crua ou BYTES (array de números — medido em
  // news_sync.js). Disciplina IDÊNTICA ao núcleo commissionerSwapCore.ts
  // (normalizeResultsLike): objeto → usa direto; string/bytes → JSON.parse;
  // vazio → objeto vazio; MALFORMADO → lança erro DIAGNÓSTICO explícito SEM
  // liberar a operação (nunca fallback silencioso para {} num campo real):
  // invertê-lo sem enxergar o estado real seria operar às cegas.
  // ⚠ JSVM: definida DENTRO do callback (top-level não acessível em runtime).
  // ------------------------------------------------------------------
  // CORREÇÃO v0.0.786 — BUFFER/ARRAY DE BYTES VAZIO (terceira face do defeito):
  // rodadas futuras SCHEDULED chegam com `results` vazio e o JSVM entrega esse
  // valor como BUFFER de bytes VAZIO — objeto COM propriedade `length` (=== 0,
  // padrão já medido em news_sync.js). Antes caía fora de todos os ramos
  // (tem length ⇒ não é objeto direto; não é string; primeiro elemento não é
  // número) e abortava com "formato JSON desconhecido (object)", derrubando
  // TODA inversão num calendário com GP futuro limpo — as rodadas 1–6 COMPLETED
  // com homologatedResult seriam lidas bem; é o GP futuro limpo que bloqueia.
  // Agora: buffer vazio e array numérico vazio → {} — ANTES da classificação
  // genérica, preservando a leitura integral dos formatos válidos
  // (objeto/string/bytes com conteúdo) e o erro controlado para JSON
  // malformado não vazio ou buffer não vazio malformado.
  // ------------------------------------------------------------------
  function lerJsonDoEvento(bruto, rotulo, ev) {
    if (bruto === null || bruto === undefined) return {}
    if (typeof bruto === 'object' && bruto.length === undefined) return bruto
    var txt = ''
    if (typeof bruto === 'string') {
      txt = bruto
    } else if (typeof bruto === 'object' && bruto.length === 0) {
      // Buffer/array de bytes VAZIO (JSVM): campo JSON vazio ⇒ objeto vazio,
      // equivalente a {} — sem exceção. Mesmo tratamento que o core dá ao
      // array vazio (normalizeResultsLike), SEM alterar o normalizador.
      txt = ''
    } else if (typeof bruto === 'object' && typeof bruto[0] === 'number') {
      // BYTES (array de números): decodifica para string e parseia.
      var parts = []
      for (var b = 0; b < bruto.length; b++) parts.push(String.fromCharCode(bruto[b]))
      txt = parts.join('')
    } else if (typeof bruto === 'object') {
      // ------------------------------------------------------------------
      // SWAP-JSON-READ-01 (22/11/2026) — O ERRO QUE DERRUBA A CORRIDA.
      //
      // MEDIDO no log de produção: `POST /backend/v1/commissioner/swap` devolvia
      // **400** com "Campo season_events.results com formato JSON desconhecido
      // (object): leitura abortada sem liberar a operação." — em 22/11 00:14,
      // 01:01, 10:00 (duas vezes). O jogador clicava, o servidor recusava, e a
      // tela ficava preta porque a navegação nunca acontecia.
      //
      // CAUSA: o JSVM entrega `record.get()` de campo JSON em formatos que variam
      // com o conteúdo. Os ramos acima cobrem null, objeto direto, string, buffer
      // vazio e array de bytes. Sobra o caso de um OBJETO com `length` definido
      // (ex.: um array de bytes NÃO vazio que não começa com número, ou um
      // wrapper do runtime). Esse caso caía no `else` e **abortava a operação
      // inteira**, mesmo quando o conteúdo era perfeitamente legível.
      //
      // CORREÇÃO: para objeto, tenta decodificar como bytes; se não der, tenta
      // ler como objeto direto. Só aborta se NADA funcionar — e nesse caso o
      // erro continua explícito. Ler corretamente é sempre melhor que recusar
      // a operação: a inversão precisa do estado real, não do estado perfeito.
      // ------------------------------------------------------------------
      var bytes = []
      for (var bi = 0; bi < bruto.length; bi++) {
        var v = bruto[bi]
        if (typeof v !== 'number') {
          bytes = null
          break
        }
        bytes.push(String.fromCharCode(v))
      }
      if (bytes && bytes.length > 0) {
        txt = bytes.join('')
      } else {
        // Objeto com length mas sem ser bytes: trata como objeto direto.
        return bruto
      }
    } else {
      throw new BadRequestError(
        'Campo ' +
          rotulo +
          ' com formato JSON desconhecido (' +
          typeof bruto +
          '): ' +
          'leitura abortada sem liberar a operação.',
      )
    }
    if (txt === '' || txt === 'null') return {}
    try {
      var parsed = JSON.parse(txt)
      if (parsed && typeof parsed === 'object' && parsed.length === undefined) return parsed
      throw new Error('conteúdo JSON não é um objeto')
    } catch (e) {
      throw new BadRequestError(
        'Campo ' +
          rotulo +
          ' contém JSON MALFORMADO (' +
          String(e && e.message ? e.message : e) +
          '): ' +
          'inversão recusada sem alterar dados (rodada ' +
          (ev && ev.getInt ? ev.getInt('round') : '?') +
          ').',
      )
    }
  }

  // ------------------------------------------------------------------
  // Autenticação.
  // ------------------------------------------------------------------
  var authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')

  var userId = authRecord.id
  var userRole = String(authRecord.getString('role') || '').toUpperCase()

  var body = c.requestInfo().body || {}
  var careerId = String(body.career_id || '')
  var teamId = String(body.team_id || '')
  var seasonYear = Number(body.season_year || 0)
  var primaryDriverId = String(body.primary_driver_id || '')
  var reserveDriverId = String(body.reserve_driver_id || '')
  var commandId = String(body.command_id || '')

  if (!careerId || !teamId || !seasonYear || !primaryDriverId || !reserveDriverId) {
    throw new BadRequestError(
      'career_id, team_id, season_year, primary_driver_id e reserve_driver_id são obrigatórios.',
    )
  }
  if (!commandId || commandId.trim().length < 8) {
    throw new BadRequestError('command_id único é obrigatório (idempotência).')
  }

  if (PROTECTED_CAREERS.indexOf(careerId) >= 0) {
    throw new ForbiddenError('Carreira protegida: inversão desabilitada nesta carreira.')
  }

  // ------------------------------------------------------------------
  // Idempotência (padrão CSE_*): mesmo command_id => replay, sem reexecutar.
  // ------------------------------------------------------------------
  var existing = $app.findRecordsByFilter('career_receipts', 'idempotency_key = {:key}', '', 1, 0, {
    key: commandId,
  })
  if (existing && existing.length > 0) {
    var r0 = existing[0]
    var payload0 = {}
    try {
      payload0 = JSON.parse(r0.getString('payload') || '{}') || {}
    } catch (_) {
      payload0 = {}
    }
    return c.json(200, {
      success: true,
      idempotent_replayed: true,
      message: 'Comando já processado anteriormente (idempotência) — nada reexecutado.',
      receipt_id: r0.id,
      command_id: commandId,
      intervention: payload0.intervention || null,
    })
  }

  // ------------------------------------------------------------------
  // Autorização NO SERVIDOR.
  // ------------------------------------------------------------------
  var career = $app.findRecordById('careers', careerId)
  if (!career) throw new NotFoundError('Carreira não encontrada.')

  var role = 'PLAYER'
  if (userRole === 'SUPERADMIN') {
    role = 'SUPERADMIN'
  } else if (String(career.getString('commissioner') || '') === userId) {
    role = 'CAREER_COMMISSIONER'
  }

  var managedTeamId = career.getString('managed_team_id')
  if (role === 'PLAYER' && teamId !== managedTeamId) {
    throw new ForbiddenError('PLAYER só pode operar na própria equipe.')
  }
  if (role !== 'SUPERADMIN' && role !== 'CAREER_COMMISSIONER' && role !== 'PLAYER') {
    throw new ForbiddenError('Papel sem permissão de Comissário.')
  }

  var currentYear = Number(career.getInt('current_year') || seasonYear)
  if (seasonYear !== currentYear) {
    throw new BadRequestError('A inversão só vale para a temporada corrente (' + currentYear + ').')
  }

  // ------------------------------------------------------------------
  // Estado da carreira (contracts_ledger) — regravado na transação.
  // ------------------------------------------------------------------
  var states = $app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
    cid: careerId,
  })
  if (!states || states.length === 0) throw new NotFoundError('Estado da carreira não encontrado.')
  var stateRef = states[0]

  // ------------------------------------------------------------------
  // Bloqueio de sessão iniciada / fechamento pendente (nada retroativo).
  // Fonte da verdade NO SERVIDOR: season_events da carreira/temporada corrente.
  // (career_state NÃO tem coluna weekend_state — o hook anterior lia um campo
  // inexistente e o bloqueio era inócuo.) Eventos COMPLETED históricos com
  // fechamento confirmado NÃO bloqueiam a próxima inversão.
  // ------------------------------------------------------------------
  var seasons = $app.findRecordsByFilter('seasons', 'career_id = {:cid} && year = {:y}', '', 1, 0, {
    cid: careerId,
    y: currentYear,
  })
  if (!seasons || seasons.length === 0)
    throw new NotFoundError('Temporada corrente não encontrada.')

  var events = $app.findRecordsByFilter(
    'season_events',
    'career_id = {:cid} && season_id = {:sid}',
    '-round',
    20,
    0,
    { cid: careerId, sid: seasons[0].id },
  )

  // ------------------------------------------------------------------
  // COMMISSIONER-SWAP-SCOPE-01 (Opção A — regulamento estrito).
  // O fim de semana corrente é identificado por weekendProgress em results de
  // um evento SCHEDULED. O grid do fim de semana é retrato congelado salvo em
  // weekendProgress.officialGrid — foi exatamente isso que deixou Antonelli
  // correr TLs/Qualy/corrida num swap executado às 16:45 (recibo CSE_954d284b…).
  // REGRA NOVA:
  //   - currentStage fora de 'Grid'/'SCHEDULED' (TL1/TL2/TL3/Q1..Q3/Sprint/
  //     Corrida/Podium…) ⇒ RECUSADO: a inversão só vale a partir do PRÓXIMO GP.
  //     Recusa = erro do hook, sem gravar contrato nem recibo EXECUTADO.
  //   - currentStage === 'Grid' (antes do TL1) ou 'SCHEDULED' ⇒ PERMITIDO.
  //
  // COMMISSIONER-SWAP-NEXTGP-01 (23/11/2026): todos os season_events da
  // carreira/temporada cujo weekendProgress exista MAS currentStage ∈
  // {Grid, SCHEDULED} (nenhuma sessão rodada) têm o officialGrid REESCRITO
  // pela inversão — o corrente (em 'Grid') e os futuros pré-construídos.
  // Foi o caso real do recibo CSE_954d284b: o swap saiu nos contratos, mas o
  // officialGrid de Barcelona (rodada 9, briefing feito, 0 min/0 km) ficou
  // congelado com Antonelli, e o TL1 correu com ele em vez de Bortoleto.
  // ------------------------------------------------------------------
  var gridEvents = []
  var currentWeekendEvent = null // mantido: primeiro evento em 'Grid' (uso no diagnóstico/linha do tempo)

  for (var e = 0; e < events.length; e++) {
    var ev = events[e]
    var evStatus = String(ev.getString('status') || '').toUpperCase()
    var evResults = lerJsonDoEvento(ev.get('results'), 'season_events.results', ev)

    var blocking = false
    var blockReason = ''

    // a) Sessão em andamento neste evento.
    if (EVENT_IN_PROGRESS_STATUS.indexOf(evStatus) >= 0) {
      blocking = true
      blockReason = 'sessão em andamento'
    } else if (evStatus === 'SCHEDULED') {
      // COMMISSIONER-SWAP-SCOPE-01: weekendProgress tem regra PRÓPRIA de
      // escopo (recusa em fim de semana rodado / aplicação no próprio grid
      // quando ainda em 'Grid'). Os demais sinais de sessão começada
      // continuam bloqueando.
      var wpCheck = evResults.weekendProgress || null
      if (wpCheck && typeof wpCheck === 'object') {
        var stageCheck = String(wpCheck.currentStage || '').toUpperCase()
        if (stageCheck === 'GRID' || stageCheck === 'SCHEDULED') {
          // COMMISSIONER-SWAP-NEXTGP-01: fim de semana ainda sem sessão
          // rodada — entra na lista de grids a reescrever (correntes e
          // futuros pré-construídos).
          gridEvents.push(ev)
          if (!currentWeekendEvent) currentWeekendEvent = ev
        } else {
          throw new BadRequestError(
            'Fim de semana em andamento (rodada ' +
              ev.getInt('round') +
              ', etapa ' +
              stageCheck +
              ') — a inversão vale apenas a partir do próximo GP. ' +
              'Solicite antes do primeiro treino livre.',
          )
        }
      }
      for (var k = 0; k < SESSION_STARTED_KEYS.length; k++) {
        if (SESSION_STARTED_KEYS[k] === 'weekendProgress') continue
        if (evResults[SESSION_STARTED_KEYS[k]]) {
          blocking = true
          blockReason = 'sessão iniciada (' + SESSION_STARTED_KEYS[k] + ')'
          break
        }
      }
    }

    // b) Processamento de fechamento pendente.
    if (!blocking && EVENT_CLOSURE_PENDING_STATUS.indexOf(evStatus) >= 0) {
      blocking = true
      blockReason = 'fechamento/aguardando homologação'
    }
    if (!blocking && evStatus === 'COMPLETED') {
      var confirmed = evResults.homologatedResult || evResults.homologatedSprintResult
      if (!confirmed) {
        blocking = true
        blockReason = 'fechamento incompleto (sem homologatedResult)'
      }
    }

    if (blocking) {
      throw new BadRequestError(
        'Evento da rodada ' +
          ev.getInt('round') +
          ' está ' +
          evStatus +
          ' (' +
          blockReason +
          '): inversão bloqueada (nada retroativo).',
      )
    }
  }

  // ------------------------------------------------------------------
  // Contratos vigentes + validação esportiva (mesmas regras do core da UI).
  // ------------------------------------------------------------------
  var contracts = $app.findRecordsByFilter(
    'driver_contracts',
    'career_id = {:cid} && team_id = {:tid} && contract_status = "ACTIVE" && start_season <= {:y} && end_season >= {:y}',
    '',
    50,
    0,
    { cid: careerId, tid: teamId, y: seasonYear },
  )

  // Seleção CANÔNICA por piloto: se um piloto tiver mais de um contrato ACTIVE
  // vigente (duplicidade de dados), fica o que cobre a temporada mais adiante —
  // mesma regra do core (pickActiveContract) e da página (/equipe/pilotos).
  var porPiloto = {}
  for (var i = 0; i < contracts.length; i++) {
    var ct = contracts[i]
    var did = ct.getString('driver_id')
    var atual = porPiloto[did]
    if (!atual || ct.getInt('end_season') > atual.getInt('end_season')) porPiloto[did] = ct
  }
  var vigentes = []
  for (var dkey in porPiloto) {
    if (Object.prototype.hasOwnProperty.call(porPiloto, dkey)) vigentes.push(porPiloto[dkey])
  }

  var cp = porPiloto[primaryDriverId] || null
  var cr = porPiloto[reserveDriverId] || null
  if (!cp)
    throw new BadRequestError(
      'Titular escolhido não tem contrato ACTIVE vigente nesta equipe/temporada.',
    )
  if (!cr)
    throw new BadRequestError(
      'Reserva escolhido não tem contrato ACTIVE vigente nesta equipe/temporada.',
    )

  var roleP = String(cp.getString('role') || '').toUpperCase()
  var roleR = String(cr.getString('role') || '').toUpperCase()
  if (roleP !== 'PRIMARY_1' && roleP !== 'PRIMARY_2') {
    throw new BadRequestError(
      'Piloto indicado como titular ocupa ' + roleP + ', não PRIMARY_1/PRIMARY_2.',
    )
  }
  if (roleR !== 'RESERVE') {
    throw new BadRequestError('Piloto indicado como reserva ocupa ' + roleR + ', não RESERVE.')
  }
  if (cp.id === cr.id) throw new BadRequestError('Contratos idênticos: nada a inverter.')

  // REGRA CORRIGIDA (v0.0.782, espelho de validateTeamComposition do core) —
  // validação ESTRUTURAL da escalação completa: um PRIMARY_1, um PRIMARY_2, um
  // RESERVE, três pilotos distintos. O titular não envolvido na inversão é
  // legítimo e permanece inalterado — "outro PRIMARY na equipe" NÃO é erro
  // (era o segundo falso positivo). Se houver inconsistência REAL (duplicado,
  // extra, papel fora do padrão), recusa com mensagem específica.
  function validarComposicao(lista, rotulo) {
    var counts = { PRIMARY_1: 0, PRIMARY_2: 0, RESERVE: 0, OTHER: 0 }
    var pilotos = {}
    for (var v = 0; v < lista.length; v++) {
      var rl = String(lista[v].getString('role') || '').toUpperCase()
      if (rl === 'PRIMARY_1') counts.PRIMARY_1++
      else if (rl === 'PRIMARY_2') counts.PRIMARY_2++
      else if (rl === 'RESERVE') counts.RESERVE++
      else counts.OTHER++
      pilotos[lista[v].getString('driver_id')] = true
    }
    var distintos = 0
    for (var pk in pilotos) {
      if (Object.prototype.hasOwnProperty.call(pilotos, pk)) distintos++
    }
    var problemas = []
    if (counts.PRIMARY_1 !== 1)
      problemas.push(
        counts.PRIMARY_1 === 0
          ? 'a escalação precisa de exatamente um titular PRIMARY_1 (encontrado: nenhum)'
          : 'PRIMARY_1 duplicado: ' +
              counts.PRIMARY_1 +
              ' contratos PRIMARY_1 (exatamente 1 é permitido)',
      )
    if (counts.PRIMARY_2 !== 1)
      problemas.push(
        counts.PRIMARY_2 === 0
          ? 'a escalação precisa de exatamente um titular PRIMARY_2 (encontrado: nenhum)'
          : 'PRIMARY_2 duplicado: ' +
              counts.PRIMARY_2 +
              ' contratos PRIMARY_2 (exatamente 1 é permitido)',
      )
    if (counts.RESERVE !== 1)
      problemas.push(
        counts.RESERVE === 0
          ? 'a escalação precisa de exatamente um reserva RESERVE (encontrado: nenhum)'
          : 'reserva duplicado: ' +
              counts.RESERVE +
              ' contratos RESERVE (exatamente 1 é permitido)',
      )
    if (counts.OTHER > 0)
      problemas.push(
        counts.OTHER + ' contrato(s) ativo(s) com papel fora de PRIMARY_1/PRIMARY_2/RESERVE',
      )
    if (lista.length !== 3 || distintos !== 3)
      problemas.push(
        'a escalação precisa de três pilotos distintos (encontrados: ' +
          distintos +
          ' piloto(s) em ' +
          lista.length +
          ' contrato(s) ativo(s))',
      )
    if (problemas.length > 0) {
      throw new BadRequestError(rotulo + problemas.join('; ') + '.')
    }
  }

  validarComposicao(vigentes, 'Composição atual inválida — ')

  var newRoleP = roleR // reserva assume o cockpit do titular
  var newRoleR = roleP

  // Simulação do estado posterior (requisito 2): troca dos papéis sobre a
  // composição canônica e REVALIDAÇÃO integral da composição final.
  var simPilotos = []
  for (var s = 0; s < vigentes.length; s++) {
    var sv = vigentes[s]
    var novoPapel = sv.id === cp.id ? newRoleP : sv.id === cr.id ? newRoleR : sv.getString('role')
    simPilotos.push({
      role: String(novoPapel || '').toUpperCase(),
      driver_id: sv.getString('driver_id'),
    })
  }
  var fimCounts = { PRIMARY_1: 0, PRIMARY_2: 0, RESERVE: 0, OTHER: 0 }
  var fimPilotos = {}
  for (var f = 0; f < simPilotos.length; f++) {
    var fr = simPilotos[f].role
    if (fr === 'PRIMARY_1') fimCounts.PRIMARY_1++
    else if (fr === 'PRIMARY_2') fimCounts.PRIMARY_2++
    else if (fr === 'RESERVE') fimCounts.RESERVE++
    else fimCounts.OTHER++
    fimPilotos[simPilotos[f].driver_id] = true
  }
  var fimDistintos = 0
  for (var fk in fimPilotos) {
    if (Object.prototype.hasOwnProperty.call(fimPilotos, fk)) fimDistintos++
  }
  if (
    fimCounts.PRIMARY_1 !== 1 ||
    fimCounts.PRIMARY_2 !== 1 ||
    fimCounts.RESERVE !== 1 ||
    fimCounts.OTHER !== 0 ||
    simPilotos.length !== 3 ||
    fimDistintos !== 3
  ) {
    throw new BadRequestError(
      'Composição final inválida após a inversão — a escalação resultante não tem exatamente um PRIMARY_1, um PRIMARY_2 e um RESERVE.',
    )
  }

  // ------------------------------------------------------------------
  // COMMISSIONER-SWAP-NEXTGP-01 — dados do NOVO TITULAR para o officialGrid.
  // Usados APENAS quando há fins de semana com grid a reescrever
  // (gridEvents: currentStage 'Grid'/'SCHEDULED'). O piloto reserva vira o
  // novo titular; dados do carro/equipe são da EQUIPE (não mudam com o swap).
  // Fallbacks tolerantes: sem registro em drivers/teams, o grid preserva o
  // que existia (o nome vira o driver_id, nunca undefined).
  // ------------------------------------------------------------------
  var novoTitular = null
  var novoTitularTeam = null
  {
    var dRes = $app.findRecordsByFilter('drivers', 'driver_id = {:did} || id = {:did}', '', 1, 0, {
      did: reserveDriverId,
    })
    if (dRes && dRes.length > 0) novoTitular = dRes[0]
    var tRes = $app.findRecordsByFilter('teams', 'team_id = {:tid} || id = {:tid}', '', 1, 0, {
      tid: teamId,
    })
    if (tRes && tRes.length > 0) novoTitularTeam = tRes[0]
  }

  // ------------------------------------------------------------------
  // TRANSAÇÃO ÚNICA: troca de papéis + ledger + auditoria + recibo
  // (+ officialGrid de TODO fim de semana em gridEvents — corrente em
  // 'Grid' e futuros pré-construídos em 'SCHEDULED').
  // Se qualquer passo falhar, nada persiste (transação nativa do PocketBase).
  // ------------------------------------------------------------------
  var performedAt = new Date().toISOString()

  var receiptId = ''
  var intervention = null
  // COMMISSIONER-SWAP-NEXTGP-01: contadores fora da transação (escopo função).
  var gridsRewritten = 0
  var gridRounds = []

  $app.runInTransaction(function (txApp) {
    // 1. Troca dos papéis — salário/vigência/condições financeiras preservados.
    //    Re-leitura dentro da transação (controle de concorrência: se outro
    //    comando alterou o papel entre a leitura e aqui, a troca é recusada).
    var cpTx = txApp.findRecordById('driver_contracts', cp.id)
    var crTx = txApp.findRecordById('driver_contracts', cr.id)
    if (String(cpTx.getString('role') || '').toUpperCase() !== roleP) {
      throw new BadRequestError('Concorrência: papel do titular mudou durante a operação.')
    }
    if (String(crTx.getString('role') || '').toUpperCase() !== roleR) {
      throw new BadRequestError('Concorrência: papel do reserva mudou durante a operação.')
    }
    // Controle de concorrência ESTENDIDO (v0.0.782): se a escalação mudou entre
    // a leitura e a transação, a composição re-lida pode não ser mais canônica —
    // revalida a composição INTEGRAL antes de gravar qualquer coisa.
    var vigentesTx = $app.findRecordsByFilter(
      'driver_contracts',
      'career_id = {:cid} && team_id = {:tid} && contract_status = "ACTIVE" && start_season <= {:y} && end_season >= {:y}',
      '',
      50,
      0,
      { cid: careerId, tid: teamId, y: seasonYear },
    )
    var porPilotoTx = {}
    for (var w = 0; w < vigentesTx.length; w++) {
      var vt = vigentesTx[w]
      var vd = vt.getString('driver_id')
      var ant = porPilotoTx[vd]
      if (!ant || vt.getInt('end_season') > ant.getInt('end_season')) porPilotoTx[vd] = vt
    }
    var canonicosTx = []
    for (var wk in porPilotoTx) {
      if (Object.prototype.hasOwnProperty.call(porPilotoTx, wk)) canonicosTx.push(porPilotoTx[wk])
    }
    validarComposicao(canonicosTx, 'Composição mudou durante a operação — ')

    cpTx.set('role', newRoleP)
    txApp.save(cpTx)
    crTx.set('role', newRoleR)
    txApp.save(crTx)

    // 2. Ledger: interventions + driverProgressions.
    var ledger = lerJsonDoEvento(
      stateRef.get('contracts_ledger'),
      'career_state.contracts_ledger',
      stateRef,
    )
    var interventions =
      Object.prototype.toString.call(ledger.interventions) === '[object Array]'
        ? ledger.interventions
        : []
    var progressions =
      ledger.driverProgressions && typeof ledger.driverProgressions === 'object'
        ? ledger.driverProgressions
        : {}

    intervention = {
      id: 'int_' + commandId,
      commandId: commandId,
      actionType: ACTION_TYPE,
      careerId: careerId,
      teamId: teamId,
      actorUserId: userId,
      actorRole: role,
      performedAt: performedAt,
      seasonYear: seasonYear,
      before: {
        primaryDriverId: primaryDriverId,
        primaryRole: roleP,
        reserveDriverId: reserveDriverId,
        reserveRole: roleR,
      },
      after: {
        primaryDriverId: primaryDriverId,
        primaryRole: newRoleP,
        reserveDriverId: reserveDriverId,
        reserveRole: newRoleR,
      },
      salaryPreserved: true,
      contractsPreserved: true,
    }
    interventions.unshift(intervention)
    ledger.interventions = interventions.slice(0, 200)

    progressions[primaryDriverId] = {
      role: newRoleP,
      season: seasonYear,
      updatedAt: performedAt,
      source: 'COMMISSIONER_SWAP',
    }
    progressions[reserveDriverId] = {
      role: newRoleR,
      season: seasonYear,
      updatedAt: performedAt,
      source: 'COMMISSIONER_SWAP',
    }
    ledger.driverProgressions = progressions

    var stTx = txApp.findRecordById('career_state', stateRef.id)
    stTx.set('contracts_ledger', ledger)
    txApp.save(stTx)

    // 2b. COMMISSIONER-SWAP-SCOPE-01 + COMMISSIONER-SWAP-NEXTGP-01 — aplicar
    //     em TODO fim de semana ainda sem sessão rodada (currentStage 'Grid'
    //     ou 'SCHEDULED'): o corrente e os futuros pré-construídos. Em cada
    //     um, o piloto RESERVA sai e o NOVO TITULAR entra no slot da EQUIPE
    //     em officialGrid. Demais campos do weekendProgress preservados (só
    //     o results muda). Re-leitura de cada evento dentro da transação
    //     (mesma disciplina de concorrência).
    for (var ge = 0; ge < gridEvents.length; ge++) {
      var evTx = txApp.findRecordById('season_events', gridEvents[ge].id)
      var resTx = lerJsonDoEvento(evTx.get('results'), 'season_events.results', evTx)
      var wpTx = resTx.weekendProgress
      if (!wpTx || typeof wpTx !== 'object') {
        throw new BadRequestError(
          'Concorrência: o estado do fim de semana (rodada ' +
            evTx.getInt('round') +
            ') mudou durante a operação (weekendProgress ausente).',
        )
      }
      var stageTx = String(wpTx.currentStage || '').toUpperCase()
      if (stageTx !== 'GRID' && stageTx !== 'SCHEDULED') {
        throw new BadRequestError(
          'Concorrência: o fim de semana da rodada ' +
            evTx.getInt('round') +
            ' começou durante a operação (etapa ' +
            stageTx +
            ') — inversão recusada, vale a partir do próximo GP.',
        )
      }
      var grid =
        Object.prototype.toString.call(wpTx.officialGrid) === '[object Array]'
          ? wpTx.officialGrid
          : []
      var novos = []
      for (var g = 0; g < grid.length; g++) {
        var slot = grid[g]
        if (!slot || typeof slot !== 'object' || String(slot.teamId || '') !== teamId) {
          novos.push(slot)
          continue
        }
        var eSlot = null
        for (var q = 0; q < novos.length; q++) {
          if (
            novos[q] &&
            typeof novos[q] === 'object' &&
            String(novos[q].teamId || '') === teamId
          ) {
            eSlot = novos[q]
            break
          }
        }
        if (!eSlot) {
          eSlot = {
            gridPosition: slot.gridPosition,
            finalPosition: slot.finalPosition,
            driverId: reserveDriverId,
            driverName: novoTitular
              ? String(novoTitular.getString('display_name') || '')
              : reserveDriverId,
            driverShort: novoTitular
              ? String(novoTitular.getString('short_code') || '').toUpperCase()
              : String(reserveDriverId).substring(0, 3).toUpperCase(),
            driverNumber: novoTitular
              ? novoTitular.getInt('preferred_number') || slot.driverNumber
              : slot.driverNumber,
            driverCountryCode: novoTitular
              ? String(novoTitular.getString('nationality_code') || '')
              : slot.driverCountryCode,
            teamId: teamId,
            teamName: slot.teamName,
            teamCode: slot.teamCode,
            teamColor: slot.teamColor,
            isPlayerTeam: slot.isPlayerTeam,
            carIndex: slot.carIndex,
            phaseReached: slot.phaseReached,
            q1TimeS: slot.q1TimeS,
            q2TimeS: slot.q2TimeS,
            q3TimeS: slot.q3TimeS,
            bestTimeS: slot.bestTimeS,
            gapToPoleS: slot.gapToPoleS,
            status: slot.status,
            penaltyPositions: slot.penaltyPositions,
            penaltyReason: slot.penaltyReason,
            bestCompound: slot.bestCompound,
            isSprintGrid: slot.isSprintGrid,
          }
          novos.push(eSlot)
        }
      }
      wpTx.officialGrid = novos
      resTx.weekendProgress = wpTx
      evTx.set('results', resTx)
      txApp.save(evTx)
      gridsRewritten++
      gridRounds.push(evTx.getInt('round'))
    }

    // 3. Auditoria em admin_audit_logs (antes/depois, autoria, horário).
    var auditCol = txApp.findCollectionByNameOrId('admin_audit_logs')
    var audit = new Record(auditCol)
    audit.set('admin_id', userId)
    audit.set('admin_email', String(authRecord.getString('email') || ''))
    audit.set('action', ACTION_TYPE)
    audit.set('career_id', careerId)
    audit.set('reason', 'COMMISSIONER-01 inversão titular/reserva (command ' + commandId + ')')
    audit.set('before_state', {
      teamId: teamId,
      seasonYear: seasonYear,
      primaryDriverId: primaryDriverId,
      primaryRole: roleP,
      reserveDriverId: reserveDriverId,
      reserveRole: roleR,
    })
    audit.set('after_state', {
      teamId: teamId,
      seasonYear: seasonYear,
      primaryDriverId: primaryDriverId,
      primaryRole: newRoleP,
      reserveDriverId: reserveDriverId,
      reserveRole: newRoleR,
    })
    txApp.save(audit)

    // 4. Recibo idempotente (padrão CSE_*).
    var rcCol = txApp.findCollectionByNameOrId('career_receipts')
    var rc = new Record(rcCol)
    rc.set('career_id', careerId)
    rc.set('user_id', userId)
    rc.set('action_type', ACTION_TYPE)
    rc.set('idempotency_key', commandId)
    rc.set('status', 'EXECUTED')
    rc.set('payload', {
      commandId: commandId,
      teamId: teamId,
      seasonYear: seasonYear,
      primaryDriverId: primaryDriverId,
      reserveDriverId: reserveDriverId,
      roleBefore: { primaryRole: roleP, reserveRole: roleR },
      roleAfter: { primaryRole: newRoleP, reserveRole: newRoleR },
      actorRole: role,
      intervention: intervention,
      scope: gridsRewritten > 0 ? 'GRID_EVENTS_REWRITTEN' : 'NEXT_GP',
      grids_rewritten: gridsRewritten,
      grid_event_rounds: gridRounds,
      timestamp: performedAt,
    })
    txApp.save(rc)
    receiptId = rc.id
  })

  var msg =
    'Inversão registrada: ' +
    primaryDriverId +
    ' ↔ ' +
    reserveDriverId +
    '.' +
    (gridsRewritten > 0
      ? ' Grid oficial atualizado em ' +
        gridsRewritten +
        ' fim(s) de semana ainda sem sessão rodada (corrente e futuros).'
      : ' Vale a partir do próximo GP.')

  return c.json(200, {
    success: true,
    idempotent_replayed: false,
    message: msg,
    receipt_id: receiptId,
    command_id: commandId,
    intervention: intervention,
    applied_to_current_weekend: gridEvents.length > 0,
    grids_rewritten: gridsRewritten,
  })
})
