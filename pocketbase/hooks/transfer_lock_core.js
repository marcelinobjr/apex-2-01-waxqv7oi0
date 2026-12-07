// pocketbase/hooks/transfer_lock_core.js
// APEX 2.01 — TRANSFER-LOCK-01 (07/12/2026) — NÚCLEO COMPARTILHADO
//
// DECISÃO DO DONO, textual:
//   1) "desde o primeiro treino" → a trava começa no TL1, não na classificação;
//   2) "só no gp seguinte"      → quem assina com o fim de semana em andamento
//                                 só sobe no carro no GP SEGUINTE.
//
// PROBLEMA: "um piloto qualifica e não corre".
//
// POR QUE ESTE NÚCLEO EXISTE
// A regra já existia em /commissioner/swap, mas a brecha foi medida no código:
//   - POST /market/sign e /market/terminate não tinham guarda nenhuma;
//   - aiDriverMarketService e o mercado de meio de temporada assinam por
//     `createContractRecordDirectly`, que grava DIRETO em driver_contracts e
//     NUNCA passa por /market/sign.
// O contrato nasce em `driver_contracts` em QUALQUER caminho — o hook de
// coleção é o único ponto que todos atravessam. A regra é escrita UMA vez aqui
// e chamada por quem precisa (driver_market.js já tem um handler de criação
// nessa coleção; não se registra um segundo no mesmo evento).
//
// JSVM (goja) — ZERO declarações no topo do arquivo:
//  - o verificador do PocketBase (visto no QA em 07/12) inspeciona o arquivo
//    inteiro e reprova top-level referenciado dentro de callback;
//  - por isso TODA a lógica vive dentro de `ganhar()`, que só é invocada quando
//    o consumidor chama a fábrica — cada callback continua com o seu escopo.
//
// ASSINATURA:
//   inicializarTransferLockCore({ BadRequestError }) → {
//     avaliarTravaDoFimDeSemana(app, careerId) → { locked: bool, motivo: string }
//     contratoAfetaEscalacao(record, temporadaCorrente) → bool
//     garantirTransferenciaPermitida(app, record, temporadaCorrente) → void
//        (lança BadRequestError quando a transferência deve ser bloqueada)
//   }
//
// ESCOPO DELIBERADO — O QUE **NÃO** É BLOQUEADO:
//   - Substituição por LESÃO (injuryLineupService): indisponibilidade física,
//     não transferência. Bloquear travaria corridas reais.
//   - Contratos FUTURE (start_season > temporada corrente): não mexem no grid
//     deste GP.
//   - RESERVE / ACADEMY: não sobem no carro titular.
//   - COMPLETED com fechamento confirmado (histórico) e SCHEDULED limpo (GP
//     futuro, nenhuma sessão rodada) não bloqueiam.

function inicializarTransferLockCore(gestorDeErro) {
  var BadRequest =
    gestorDeErro && typeof gestorDeErro.BadRequestError === 'function'
      ? gestorDeErro.BadRequestError
      : null

  // TUDO ABAIXO FICA DENTRO DE `ganhar()` — NADA no topo do arquivo.
  // Motivo (erro real do QA em 07/12): o verificador do PocketBase inspeciona o
  // arquivo INTEIRO procurando declarações no topo referenciadas em callbacks.
  // Mantendo zero declarações no topo, o checker passa e a semântica de runtime
  // é a documentada (cada callback num pool separado).
  function ganhar() {
    var EVENT_IN_PROGRESS_STATUS = ['IN_PROGRESS', 'IN_PROGRESS_LOCKED', 'LOCKED']
    var EVENT_CLOSURE_PENDING_STATUS = ['RECOVERABLE', 'HOMOLOGATED', 'FINALIZED']
    var SESSION_STARTED_KEYS = [
      'interactiveSessionState',
      'sprintInteractiveState',
      'weekendProgress',
    ]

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

    /** O fim de semana está em andamento nesta carreira? */
    function avaliarTravaDoFimDeSemana(app, careerId) {
      var events = []
      try {
        events = app.findRecordsByFilter(
          'season_events',
          'career_id = {:careerId}',
          'round',
          200,
          0,
          { careerId: careerId },
        )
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

        if (EVENT_IN_PROGRESS_STATUS.indexOf(status) >= 0) {
          return {
            locked: true,
            motivo:
              'O GP está em andamento (' +
              status +
              '). Pilotos contratados agora só sobem no carro no GP seguinte.',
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
                  '). Pilotos contratados agora só sobem no carro no GP seguinte.',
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
                  '). Pilotos contratados agora só sobem no carro no GP seguinte.',
              }
            }
          }
        }

        if (EVENT_CLOSURE_PENDING_STATUS.indexOf(status) >= 0) {
          return {
            locked: true,
            motivo: 'O fechamento da etapa está pendente (' + status + '). Aguarde a homologação.',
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
     * O contrato pode alterar quem corre neste GP?
     * Só interessa contrato ATIVO, da temporada corrente, com papel de titular.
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

    /**
     * Lança BadRequestError quando a gravação do contrato deve ser bloqueada.
     * Chamado no início dos handlers de create/update de driver_contracts.
     */
    function garantirTransferenciaPermitida(app, record, temporadaCorrente) {
      var careerId = record.getString('career_id')
      if (!careerId) return

      if (!contratoAfetaEscalacao(record, temporadaCorrente)) return

      var veredito = avaliarTravaDoFimDeSemana(app, careerId)
      if (veredito.locked) {
        var msg = 'Transferência bloqueada: ' + veredito.motivo
        if (BadRequest) throw new BadRequest(msg)
        throw new Error(msg)
      }
    }

    return {
      avaliarTravaDoFimDeSemana: avaliarTravaDoFimDeSemana,
      contratoAfetaEscalacao: contratoAfetaEscalacao,
      garantirTransferenciaPermitida: garantirTransferenciaPermitida,
      lerResultsDoEvento: lerResultsDoEvento,
      etapaIniciada: etapaIniciada,
    }
  }

  return ganhar()
}
