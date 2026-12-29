// pocketbase/hooks/apex21_game_clock.js
// APEX GP MANAGER 2.01 — APEX_21 / R03 — RELÓGIO DO JOGO (leitura)
//
// Estado temporal da carreira ativa: data do jogo, fase da temporada, agenda
// projetada e bloqueio legítimo. Persistido em career_state (game_date +
// game_clock). Este arquivo NÃO processa esporte: pontos, dinheiro, peças,
// contratos e homologação continuam nos serviços canônicos.
//
// ARQUITETURA DO JSVM
// O PocketBase roda cada callback num pool de VM separado: nada declarado no
// topo do arquivo existe dentro do handler. Por isso a lógica vive inteira
// dentro do callback — e o avanço da data mora em arquivo próprio
// (apex21_game_clock_advance.js), que repete o que precisa.
//
// FONTE DAS RODADAS (importante)
// A agenda sai de `season_events` da temporada da carreira — são as rodadas
// REALMENTE criadas, com circuito e formato reais. `careers.calendar_frozen`
// é usado como fallback (carreiras antigas sem eventos). `official_calendars`
// NÃO é lido: está vazio neste projeto e não é a fonte da carreira.
//
// FUSO: a data é AAAA-MM-DD em texto. O relógio do navegador nunca entra.

routerAdd('GET', '/backend/v1/career/clock', (c) => {
  const careerId = c.request.url.query().get('career_id') || ''
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  // ---- autorização: a carreira precisa pertencer ao usuário autenticado
  if (!c.auth) throw new UnauthorizedError('Usuário não autenticado.')
  let career = null
  try {
    career = $app.findRecordById('careers', careerId)
  } catch (_) {
    throw new BadRequestError('Carreira não encontrada: ' + careerId)
  }
  const owner = career.getString('user_id')
  const role = c.auth.getString('role')
  const isAdmin = role === 'SUPERADMIN' || role === 'admin' || role === 'ADMIN'
  if (owner !== c.auth.id && !isAdmin) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  function readJson(record, field, fallback) {
    try {
      const raw = record.getString(field)
      if (!raw || raw === 'null') return fallback
      const parsed = JSON.parse(raw)
      return parsed === null ? fallback : parsed
    } catch (_) {
      return fallback
    }
  }

  function addDays(isoDate, days) {
    const parts = String(isoDate).split('-')
    const base = Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
    return new Date(base + days * 86400000).toISOString().slice(0, 10)
  }

  let careerState = null
  try {
    careerState = $app.findFirstRecordByFilter('career_state', 'career_id = "' + careerId + '"')
  } catch (_) {
    throw new BadRequestError('Carreira sem estado (career_state). Abra Minha Equipe uma vez.')
  }

  let season = null
  try {
    const list = $app.findRecordsByFilter(
      'seasons',
      'career_id = "' + careerId + '"',
      '-year,-created',
      1,
      0,
    )
    if (list.length > 0) season = list[0]
  } catch (_) {
    /* segue sem temporada */
  }

  const currentRound = season ? season.getInt('current_round') || 1 : 1
  const seasonYear = season ? season.getInt('year') : career.getInt('current_year') || 2026

  // ---- RODADAS: season_events é a fonte real da carreira
  let events = []
  if (season) {
    try {
      events = $app.findRecordsByFilter(
        'season_events',
        'season_id = "' + season.id + '"',
        'round',
        0,
        0,
      )
    } catch (_) {
      events = []
    }
  }

  // ---- FASE E BLOQUEIO (lidos do progresso canônico do fim de semana)
  let phase = 'PRE_SEASON'
  let blocked = false
  let blockedReason = ''
  let blockedRoute = ''
  let weekendStage = ''
  let weekendFormat = ''
  let eventId = ''
  let homologatedRounds = 0

  for (let i = 0; i < events.length; i++) {
    const r = readJson(events[i], 'results', {}) || {}
    if (r.homologatedResult) homologatedRounds = homologatedRounds + 1
    if (events[i].getInt('round') !== currentRound) continue

    eventId = events[i].id
    weekendFormat = events[i].getString('weekend_format') || ''
    const progress = r.weekendProgress || null

    if (r.homologatedResult) {
      // Rodada corrente homologada: pós-GP. Avanço liberado até a próxima.
      phase = 'POST_GP'
    } else if (progress && progress.currentStage) {
      weekendStage = progress.currentStage
      if (progress.currentStage === 'BRIEFING') {
        phase = 'GP_PREP'
      } else if (progress.currentStage === 'Podium') {
        // Pódio sem homologação = resultado aguardando homologação oficial.
        phase = 'POST_GP'
      } else {
        phase = 'WEEKEND'
        blocked = true
        blockedReason =
          'O fim de semana da rodada ' +
          currentRound +
          ' está em andamento (etapa ' +
          progress.currentStage +
          '). Conclua a sessão antes de avançar a data.'
        blockedRoute = '/temporada/fim-de-semana/' + events[i].id
      }
    } else {
      phase = 'GP_PREP'
    }
  }

  // ---- PRÓXIMA SESSÃO DO FIM DE SEMANA (APEX_21 / R05)
  //
  // O jogador não deve adivinhar o que a pista espera dele. `weekendProgress`
  // guarda só a etapa CORRENTE; a próxima sai da sequência canônica do formato,
  // que é a MESMA de weekendStateService.getWeekendStagesSequence — replicada
  // aqui porque o JSVM do hook não importa o serviço do frontend.
  //
  // Se a sequência divergir no futuro, a Central mostra um rótulo errado, nunca
  // um estado inventado: quando não há progresso, a próxima é a primeira.
  let nextStage = ''
  let nextStageLabel = ''
  let stageIndex = -1
  let stageTotal = 0
  {
    const isSprint = (weekendFormat || '').toUpperCase() === 'SPRINT'
    const seq = isSprint
      ? [
          'BRIEFING',
          'TL1',
          'SQ1',
          'SQ2',
          'SQ3',
          'GridSprint',
          'Sprint',
          'Resultado Sprint',
          'Q1',
          'Q2',
          'Q3',
          'Grid',
          'Strategy',
          'Corrida',
          'Podium',
        ]
      : ['BRIEFING', 'TL1', 'TL2', 'TL3', 'Q1', 'Q2', 'Q3', 'Grid', 'Strategy', 'Corrida', 'Podium']
    const rotulos = {
      BRIEFING: 'Briefing técnico',
      TL1: 'Treino Livre 1 (TL1)',
      TL2: 'Treino Livre 2 (TL2)',
      TL3: 'Treino Livre 3 (TL3)',
      SQ1: 'Qualificação Sprint 1 (SQ1)',
      SQ2: 'Qualificação Sprint 2 (SQ2)',
      SQ3: 'Qualificação Sprint 3 (SQ3)',
      GridSprint: 'Grid da Sprint',
      Sprint: 'Sprint',
      'Resultado Sprint': 'Resultado da Sprint',
      Q1: 'Qualificação 1 (Q1)',
      Q2: 'Qualificação 2 (Q2)',
      Q3: 'Qualificação 3 (Q3)',
      Grid: 'Grid de largada',
      Strategy: 'Estratégia pré-corrida',
      Corrida: 'Corrida',
      Podium: 'Pódio',
    }
    stageTotal = seq.length
    // Sem etapa gravada, a corrida do fim de semana começa no briefing.
    const atual = weekendStage || seq[0]
    const idx = seq.indexOf(atual)
    if (idx >= 0 && idx < seq.length - 1) {
      nextStage = seq[idx + 1]
      stageIndex = idx + 1
    } else if (idx === seq.length - 1) {
      nextStage = ''
      stageIndex = idx
    } else {
      nextStage = seq[1] || ''
      stageIndex = 1
    }
    nextStageLabel = nextStage ? rotulos[nextStage] || nextStage : ''
  }

  // ---- AGENDA projetada. Datas são PROJEÇÃO de calendário (uma rodada por
  // semana a partir de 8 de março do ano da temporada), nunca fato esportivo:
  // resultado continua vindo de season_events.
  const agenda = []
  const totalRounds = events.length
  if (totalRounds > 0) {
    const start = Date.UTC(seasonYear, 2, 8)
    for (let i = 0; i < events.length; i++) {
      const roundNumber = events[i].getInt('round') || i + 1
      const gpIso = new Date(start + (roundNumber - 1) * 7 * 86400000).toISOString().slice(0, 10)
      const circuitId = events[i].getString('circuit_id') || ''
      const trackName = events[i].getString('track_name') || 'Rodada ' + roundNumber
      const fmt = events[i].getString('weekend_format') || 'STANDARD'

      agenda.push({
        id: 'GP_R' + roundNumber,
        date: gpIso,
        kind: 'GP',
        title: 'GP — ' + trackName,
        ownerModule: 'temporada',
        actionRoute: '/temporada',
        status:
          roundNumber < currentRound
            ? 'DONE'
            : roundNumber === currentRound
              ? 'CURRENT'
              : 'PLANNED',
        mandatory: true,
        refId: 'R' + roundNumber,
        meta: {
          round: roundNumber,
          circuitId: circuitId,
          format: fmt === 'SPRINT' ? 'SPRINT' : 'CONVENTIONAL',
          type: 'ESPORTIVO',
        },
      })
    }
  }

  // ---- DATA: a gravada manda — ATÉ PROVAR-SE VELHA.
  //
  // DEFEITO MEDIDO (27/12/2026, relato do dono: "a central está parada, já vamos
  // para a 5ª etapa... a data e o circuito está errado").
  //
  // `career_state.game_date` estava em 2026-03-07 — a véspera da RODADA 1 —
  // enquanto `seasons.current_round` já era 5 e as rodadas 1 a 4 estavam
  // HOMOLOGADAS. A causa: homologar um GP não move o relógio; o relógio só anda
  // pelo botão de avançar. Quem jogou pelo fluxo esportivo (o normal) nunca
  // pressiona esse botão, então a data congela na largada da temporada.
  //
  // A data gravada não é "a verdade": é o último avanço MANUAL. Quando o esporte
  // já andou além dela, ela é provadamente obsoleta. A data efetiva passa a ser
  // a véspera da rodada corrente — a MESMA derivação que este hook já usava para
  // carreira sem data nenhuma. Nada novo é inventado: a regra já existia, só não
  // era aplicada quando havia uma data velha gravada.
  //
  // GUARDA: só reconcilia quando a rodada ANTERIOR está homologada
  // (`homologatedRounds >= currentRound - 1`). Sem isso, uma rodada em andamento
  // veria a data saltar por baixo do jogador.
  //
  // A leitura não grava (sem efeito colateral): devolve `dateReconciled` e
  // `storedGameDate` para a tela e para o avanço usarem a mesma conta.
  const storedDate = careerState.getString('game_date') || ''
  const clock = readJson(careerState, 'game_clock', {}) || {}

  const startDoAno = Date.UTC(seasonYear, 2, 8)
  const gpDaRodadaCorrente = new Date(startDoAno + (currentRound - 1) * 7 * 86400000)
    .toISOString()
    .slice(0, 10)
  const vesperaDaRodadaCorrente = addDays(gpDaRodadaCorrente, -4)

  let gameDate = storedDate
  let derived = false
  let dateReconciled = false
  if (!gameDate) {
    derived = true
    gameDate = vesperaDaRodadaCorrente
  } else if (gameDate < vesperaDaRodadaCorrente && homologatedRounds >= currentRound - 1) {
    gameDate = vesperaDaRodadaCorrente
    dateReconciled = true
  }

  // --------------------------------------------------------------------------
  // CLOCK-STAGE-SYNC (30/12/2026) — relógio acompanha a etapa do fim de semana
  //
  // Relato do dono: "já andei umas 30 voltas na corrida de Monaco e aqui
  // continua na sexta". O relógio só andava pelo botão Avançar 1 dia — mas o
  // botão é BLOQUEADO durante o fim de semana (WEEKEND), então quem disputa a
  // corrida de domingo via a data presa na sexta (dia canônico de TL1/TL2).
  //
  // Regra: quando o fim de semana da rodada corrente está EM ANDAMENTO (ou já
  // terminou, aguardando homologação — Podium), a data efetiva do jogo é o dia
  // canônico da etapa corrente — a MESMA projeção do weekendPlan (GP 8/3 +
  // 7 dias por rodada; quinta = chegada, sexta = TL1+TL2, sábado = TL3 +
  // Qualificação, domingo = Grid/Estratégia/Corrida/Pódio).
  //
  // NUNCA recua: se a data gravada (ou já reconciliada) passou do dia canônico
  // da etapa, a gravada manda. Sem etapa mapeável, nada muda. A leitura
  // continua SEM escrita: `gameDateSyncedFromStage` explica a correção à tela.
  // --------------------------------------------------------------------------
  let stageDateSynced = ''
  if ((phase === 'WEEKEND' || weekendStage === 'Podium') && weekendStage) {
    const offsetDoDia = {
      TL1: -2,
      TL2: -2,
      TL3: -1,
      SQ1: -1,
      SQ2: -1,
      SQ3: -1,
      GridSprint: -1,
      Sprint: -1,
      'Resultado Sprint': -1,
      Q1: -1,
      Q2: -1,
      Q3: -1,
      Grid: 0,
      Strategy: 0,
      Corrida: 0,
      Podium: 0,
    }[weekendStage]
    if (offsetDoDia !== undefined) {
      const diaCanonico = addDays(gpDaRodadaCorrente, offsetDoDia)
      if (diaCanonico > gameDate) {
        gameDate = diaCanonico
        stageDateSynced = weekendStage
      }
    }
  }

  // ==========================================================================
  // PLANO DO FIM DE SEMANA (dias × sessões)
  //
  // Sequência oficial definida pelo dono: QUINTA = chegada/preparação, SEXTA =
  // TL1 e TL2, SÁBADO = TL3 e Qualificação, DOMINGO = corrida.
  //
  // As sessões NÃO são inventadas: saem da MESMA sequência canônica do formato
  // (weekendStateService.getWeekendStagesSequence, replicada acima), apenas
  // AGRUPADAS por dia, com o GP projetado no domingo (8/3 + 7 dias por rodada,
  // a mesma regra da agenda deste hook). `isCurrent` marca o dia do jogo.
  // ==========================================================================
  let weekendPlan = []
  {
    const gpDaRodada = new Date(Date.UTC(seasonYear, 2, 8) + (currentRound - 1) * 7 * 86400000)
      .toISOString()
      .slice(0, 10)
    const isSprintFmt = (weekendFormat || '').toUpperCase() === 'SPRINT'
    const seqFmt = isSprintFmt
      ? [
          'BRIEFING',
          'TL1',
          'SQ1',
          'SQ2',
          'SQ3',
          'GridSprint',
          'Sprint',
          'Resultado Sprint',
          'Q1',
          'Q2',
          'Q3',
          'Grid',
          'Strategy',
          'Corrida',
          'Podium',
        ]
      : ['BRIEFING', 'TL1', 'TL2', 'TL3', 'Q1', 'Q2', 'Q3', 'Grid', 'Strategy', 'Corrida', 'Podium']
    const diaDaEtapa = {
      BRIEFING: 0,
      TL1: 1,
      TL2: 1,
      TL3: 2,
      SQ1: 2,
      SQ2: 2,
      SQ3: 2,
      GridSprint: 2,
      Sprint: 2,
      'Resultado Sprint': 2,
      Q1: 2,
      Q2: 2,
      Q3: 2,
      Grid: 3,
      Strategy: 3,
      Corrida: 3,
      Podium: 3,
    }
    const nomeCurto = {
      BRIEFING: 'Briefing',
      TL1: 'TL1',
      TL2: 'TL2',
      TL3: 'TL3',
      SQ1: 'Qualif. Sprint',
      SQ2: 'Qualif. Sprint',
      SQ3: 'Qualif. Sprint',
      GridSprint: 'Grid da Sprint',
      Sprint: 'Sprint',
      'Resultado Sprint': 'Resultado da Sprint',
      Q1: 'Qualificação',
      Q2: 'Qualificação',
      Q3: 'Qualificação',
      Grid: 'Grid de largada',
      Strategy: 'Estratégia',
      Corrida: 'Corrida',
      Podium: 'Pódio',
    }
    const dias = [
      { offset: -3, fixo: 'Chegada e preparação', stages: [] },
      { offset: -2, fixo: '', stages: [] },
      { offset: -1, fixo: '', stages: [] },
      { offset: 0, fixo: 'Corrida', stages: [] },
    ]
    for (let s = 0; s < seqFmt.length; s++) {
      const etapa = seqFmt[s]
      const dia = diaDaEtapa[etapa]
      if (dia === undefined) continue
      const nome = nomeCurto[etapa] || etapa
      if (dias[dia].stages.indexOf(nome) === -1) dias[dia].stages.push(nome)
    }
    for (let d = 0; d < dias.length; d++) {
      const data = addDays(gpDaRodada, dias[d].offset)
      const label = dias[d].fixo || (dias[d].stages.length > 0 ? dias[d].stages.join(' + ') : '')
      weekendPlan.push({
        date: data,
        label: label,
        stages: dias[d].stages,
        isCurrent: data === gameDate,
      })
    }
  }

  // ==========================================================================
  // AGENDA DE GESTÃO (R04)
  //
  // P&D, instalações e contratos NÃO guardam data absoluta: guardam RODADAS
  // (`rd_projects.rounds_remaining`, `facility_projects.rounds_remaining`,
  // `driver_contracts.end_season`). A data sai da MESMA projeção usada pelos
  // GPs — assim um compromisso de gestão nunca cai num dia inventado e some
  // quando a temporada não tem calendário (totalRounds = 0).
  //
  // `type` no item distingue compromisso esportivo de compromisso de gestão:
  // a tela filtra por ele. `ownerModule` continua apontando o módulo dono.
  // ==========================================================================
  if (totalRounds > 0) {
    const baseUTC = Date.UTC(seasonYear, 2, 8)

    // Rodada projetada -> data do jogo (a mesma regra dos GPs).
    function dataDaRodada(rodada) {
      const n = rodada < 1 ? 1 : rodada > totalRounds ? totalRounds : rodada
      return new Date(baseUTC + (n - 1) * 7 * 86400000).toISOString().slice(0, 10)
    }

    function statusDoItem(data) {
      if (data < gameDate) return 'DONE'
      if (data === gameDate) return 'CURRENT'
      return 'PLANNED'
    }

    // ---- P&D: previsão de conclusão em rodadas.
    try {
      const rds = $app.findRecordsByFilter(
        'rd_projects',
        'career_id = "' + careerId + '"',
        '-created',
        0,
        0,
      )
      for (let i = 0; i < rds.length; i++) {
        const st = rds[i].getString('status_canonical') || rds[i].getString('status') || ''
        if (st === 'CANCELLED' || st === 'FAILED' || st === 'INSTALLED') continue

        const nome = rds[i].getString('name') || 'Projeto de P&D'
        const peca = rds[i].getString('component_name') || ''
        const pronto = st === 'READY'
        const restantes = rds[i].getInt('rounds_remaining')
        let data = ''
        if (pronto) {
          // Já saiu da fábrica: o compromisso é AGORA, não no futuro.
          data = gameDate
        } else if (restantes > 0) {
          data = dataDaRodada(currentRound + restantes)
        } else {
          // Sem previsão confiável: não vira compromisso datado.
          continue
        }

        agenda.push({
          id: 'RD_' + rds[i].id,
          date: data,
          kind: pronto ? 'PD_PRONTO' : 'PD_PREVISTO',
          title: pronto ? 'P&D pronto: ' + nome : 'P&D previsto: ' + nome,
          ownerModule: 'equipe',
          actionRoute: '/equipe/projetos',
          status: statusDoItem(data),
          mandatory: false,
          refId: rds[i].id,
          meta: { type: 'GESTAO', detail: peca, format: '' },
        })
      }
    } catch (_) {
      /* sem P&D legível: a agenda esportiva continua válida */
    }

    // ---- Instalações: idem, mesma unidade de tempo.
    try {
      const facs = $app.findRecordsByFilter(
        'facility_projects',
        'career_id = "' + careerId + '"',
        '-created',
        0,
        0,
      )
      for (let i = 0; i < facs.length; i++) {
        const st = facs[i].getString('status') || ''
        if (st === 'CANCELLED' || st === 'FAILED' || st === 'COMPLETED') continue

        const nome = facs[i].getString('facility_name') || 'Instalação'
        const restantes = facs[i].getInt('rounds_remaining')
        if (restantes <= 0) continue
        const data = dataDaRodada(currentRound + restantes)

        agenda.push({
          id: 'FAC_' + facs[i].id,
          date: data,
          kind: 'INSTALACAO',
          title: 'Obra prevista: ' + nome,
          ownerModule: 'equipe',
          actionRoute: '/equipe/estruturas',
          status: statusDoItem(data),
          mandatory: false,
          refId: facs[i].id,
          meta: { type: 'GESTAO', detail: 'Nível ' + facs[i].getInt('to_level'), format: '' },
        })
      }
    } catch (_) {
      /* sem instalações legíveis */
    }

    // ---- Contratos: vencem ao fim da temporada do `end_season`.
    // O título leva o CÓDIGO do piloto (pil_0069) porque o catálogo de nomes
    // vive no frontend; a tela troca pelo nome canônico antes de exibir.
    try {
      const ctrs = $app.findRecordsByFilter(
        'driver_contracts',
        'career_id = "' +
          careerId +
          '" && team_id = "' +
          career.getString('managed_team_id') +
          '" && contract_status = "ACTIVE"',
        'end_season',
        0,
        0,
      )
      for (let i = 0; i < ctrs.length; i++) {
        const fim = ctrs[i].getInt('end_season')
        if (!fim || fim > seasonYear) continue
        const data = dataDaRodada(totalRounds)
        agenda.push({
          id: 'CTR_' + ctrs[i].id,
          date: data,
          kind: 'CONTRATO',
          title: 'Contrato vence ao fim da temporada',
          ownerModule: 'equipe',
          actionRoute: '/equipe/pilotos',
          status: statusDoItem(data),
          mandatory: false,
          refId: ctrs[i].getString('driver_id') || '',
          meta: { type: 'GESTAO', detail: 'Temporada ' + fim, format: '' },
        })
      }
    } catch (_) {
      /* sem contratos legíveis */
    }

    // Ordem cronológica única para esporte e gestão: a linha do tempo não
    // pode contar duas histórias em sequências diferentes.
    agenda.sort(function (a, b) {
      if (a.date < b.date) return -1
      if (a.date > b.date) return 1
      return String(a.id) < String(b.id) ? -1 : 1
    })
  }

  // ---- PRÓXIMO EVENTO: pela RODADA, nunca pela data.
  //
  // SEGUNDA CAUSA do mesmo relato ("o circuito está errado"). O próximo evento
  // era o primeiro item da agenda com `date >= gameDate`. Como a data estava
  // presa em 7 de março, o primeiro GP "no futuro" era o da RODADA 1 — Albert
  // Park — e a Central mandava entrar no GP australiano na quinta rodada.
  //
  // A rodada é FATO (`seasons.current_round`); a data é projeção. Quando as
  // duas discordam, quem manda é a rodada. Aqui a escolha passa a ser explícita:
  // primeiro o GP da rodada corrente (se ainda não homologado), senão o da
  // primeira rodada à frente. A data entra apenas como desempate do que sobra.
  let nextEvent = null
  for (let i = 0; i < agenda.length; i++) {
    if (agenda[i].kind !== 'GP') continue
    const rodadaDoItem = agenda[i].meta && agenda[i].meta.round
    if (rodadaDoItem === currentRound && agenda[i].status !== 'DONE') {
      nextEvent = agenda[i]
      break
    }
  }
  if (!nextEvent) {
    for (let i = 0; i < agenda.length; i++) {
      if (agenda[i].kind !== 'GP') continue
      const rodadaDoItem = agenda[i].meta && agenda[i].meta.round
      if (typeof rodadaDoItem === 'number' && rodadaDoItem > currentRound) {
        nextEvent = agenda[i]
        break
      }
    }
  }
  // Último recurso: agenda vazia ou rodadas sem número — a data decide.
  if (!nextEvent) {
    for (let i = 0; i < agenda.length; i++) {
      if (agenda[i].date >= gameDate && agenda[i].kind === 'GP') {
        nextEvent = agenda[i]
        break
      }
    }
  }

  return c.json(200, {
    ok: true,
    careerId: careerId,
    seasonYear: seasonYear,
    seasonId: season ? season.id : '',
    gameDate: gameDate,
    derived: derived,
    // Transparência da reconciliação (27/12/2026): a data efetiva deixou de ser
    // a gravada porque o esporte já andou além dela. `storedGameDate` é o que
    // está no banco; `dateReconciled` diz que a data exibida foi corrigida.
    storedGameDate: storedDate,
    dateReconciled: dateReconciled,
    // CLOCK-STAGE-SYNC: etapa que puxou a data para o dia canônico (vazia quando
    // a data veio da gravação ou da reconciliação normal). A tela usa para
    // explicar "a data acompanhou a etapa Corrida (domingo)".
    gameDateSyncedFromStage: stageDateSynced,
    phase: phase,
    currentRound: currentRound,
    totalRounds: totalRounds,
    eventId: eventId,
    weekendStage: weekendStage,
    weekendFormat: weekendFormat,
    // APEX_21 / R05: qual sessão do fim de semana toca agora. Sem isso a
    // Central mandava "preparar e disputar o GP" já na sexta, sem dizer que o
    // próximo passo é o TL1.
    nextStage: nextStage,
    nextStageLabel: nextStageLabel,
    stageIndex: stageIndex,
    stageTotal: stageTotal,
    homologatedRounds: homologatedRounds,
    blocked: blocked,
    blockedReason: blockedReason,
    blockedRoute: blockedRoute,
    nextEvent: nextEvent,
    agenda: agenda,
    weekendPlan: weekendPlan,
    calendarAvailable: totalRounds > 0,
    lastAdvanceAt: clock.lastAdvanceAt || '',
    lastAdvanceKind: clock.lastAdvanceKind || '',
  })
})
