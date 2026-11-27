/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0101: INJURY-LINEUP-GRID-REPAIR — tira a piloto lesionada do grid da R14.
 *
 * O CASO
 * ------
 * Kaylee Countryman (`pil_0017`, McLaren `team_0002`) sofreu lesão GRAVE na rodada 13/2027
 * com retorno previsto na rodada 24. Mesmo assim, o grid de largada da rodada 14
 * (Hungaroring, evento `ilkre6cimccdfjz`, carreira `dz6x70tw5ce3vbr`) foi gravado com ela
 * na posição 13 — status `SEM_TEMPO`, sem nenhum tempo de volta.
 *
 * POR QUE A CORREÇÃO DE CÓDIGO NÃO ALCANÇOU ESTE GRID
 * --------------------------------------------------
 * A v0.0.659 corrigiu quem MONTA o grid (o cockpit passou a ser derivado quando `carIndex`
 * falta). Mas a corrida não remonta: `weekendSimulationService` lê
 * `weekendState.officialGrid` já persistido. Código novo não reescreve dado antigo —
 * e o dono pediu expressamente para não reescrever sessões concluídas.
 *
 * POR QUE ESTA ESCRITA É AUTORIZADA
 * ---------------------------------
 * O dono autorizou explicitamente ("reconstroi") ao ser informado de que, sem isso, a
 * piloto lesionada disputaria a prova. O evento está `SCHEDULED` (a corrida NÃO rodou) e
 * não possui `homologatedResult` nem `raceResults`: nada homologado é tocado.
 *
 * O QUE É ALTERADO — E O QUE NÃO É
 * --------------------------------
 * ALTERADO: a identidade do ocupante da posição 13 do grid. Sai `pil_0017`
 * (Kaylee), entra `pil_0003` (Kimi Antonelli), o reserva apto da McLaren
 * (`reserveByTeam.team_0002`).
 *
 * PRESERVADO: a posição 13, a equipe (McLaren `team_0002`, código MCL, cor #FF8000),
 * o status `SEM_TEMPO` e `bestTimeS: null`.
 *
 * NÃO INVENTADO: nenhum tempo de volta. Antonelli não marcou tempo na classificação
 * desta etapa — herda a vaga, não um cronômetro. É exatamente o que o grid já dizia da
 * Kaylee, 22 pilotos dos quais 11 largam sem tempo.
 *
 * ESCOPO: apenas `season_events.results.weekendProgress.officialGrid` deste evento.
 * Não toca quali, TLs, standings, nem qualquer outro evento.
 */

migrate(
  (app) => {
    const eventId = 'ilkre6cimccdfjz'
    const seasonId = 'pazg1cbqtqpk1tz'
    const careerId = 'dz6x70tw5ce3vbr'
    const teamId = 'team_0002'
    const lesionadaId = 'pil_0017'
    const substitutoId = 'pil_0003'

    const evs = app.findRecordsByFilter('season_events', 'id = "' + eventId + '"', '', 1, 0)
    if (!evs || evs.length === 0) {
      console.log('[0101] evento não encontrado. Abortando.')
      return
    }
    const ev = evs[0]

    // Só age em etapa não iniciada: se a corrida já foi disputada, NÃO mexe.
    if (ev.getString('status') === 'COMPLETED') {
      console.log('[0101] evento já COMPLETED — não reescrevo resultado. Abortando.')
      return
    }

    let results = {}
    try {
      results = JSON.parse(ev.getString('results') || '{}')
    } catch (_) {
      console.log('[0101] results ilegível. Abortando.')
      return
    }

    // Guarda de segurança: nada homologado pode existir neste evento.
    if (results.homologatedResult || results.raceResults) {
      console.log('[0101] evento tem resultado homologado — não toco. Abortando.')
      return
    }

    const wp = results.weekendProgress
    if (!wp || !Array.isArray(wp.officialGrid)) {
      console.log('[0101] weekendProgress.officialGrid ausente. Abortando.')
      return
    }

    // Confirma que a lesão está vigente no ledger gravado do fim de semana.
    const ledger = wp.contracts_ledger || {}
    const active = (ledger.injuryLedger && ledger.injuryLedger.active) || {}
    const lesao = active[lesionadaId]
    if (!lesao) {
      console.log('[0101] sem lesão ativa para ' + lesionadaId + '. Abortando.')
      return
    }

    const retSeason = Number(lesao.returnsAtSeason) || 0
    const retRound = Number(lesao.returnsAtRound) || 0
    const anoEvento = Number(lesao.injuredAtSeason) || 2027
    const rodadaEvento = Number(ev.getInt('round'))
    const aptoAPartirDe =
      anoEvento > retSeason || (anoEvento === retSeason && rodadaEvento >= retRound)
    if (aptoAPartirDe) {
      console.log('[0101] a piloto já estaria apta nesta etapa. Abortando.')
      return
    }

    // Localiza a vaga da lesionada no grid.
    let idx = -1
    for (let i = 0; i < wp.officialGrid.length; i++) {
      const g = wp.officialGrid[i]
      if (g && g.driverId === lesionadaId && g.teamId === teamId) {
        idx = i
        break
      }
    }
    if (idx < 0) {
      console.log('[0101] lesionada não está no grid. Nada a fazer.')
      return
    }

    // O substituto precisa estar apto e ser o reserva desta equipe.
    const reserva = (wp.reserveByTeam && wp.reserveByTeam[teamId]) || ''
    if (reserva !== substitutoId) {
      console.log(
        '[0101] reserva da equipe é "' + reserva + '", esperado "' + substitutoId + '". Abortando.',
      )
      return
    }
    if (active[substitutoId]) {
      console.log('[0101] o substituto também está lesionado. Abortando.')
      return
    }

    // O substituto não pode já ocupar outra vaga no grid.
    for (const g of wp.officialGrid) {
      if (g && g.driverId === substitutoId) {
        console.log('[0101] substituto já está no grid. Abortando para não duplicar.')
        return
      }
    }

    // Snapshot para o recibo de auditoria.
    const antes = JSON.parse(JSON.stringify(wp.officialGrid[idx]))

    const vaga = wp.officialGrid[idx]
    vaga.driverId = substitutoId
    vaga.driverName = 'Kimi Antonelli'
    vaga.driverShort = 'ANT'
    // Equipe, posição, status e ausência de tempo são PRESERVADOS de propósito:
    // ele assume a vaga, não um cronômetro que não marcou.
    vaga.isSubstitute = true
    vaga.replacedDriverId = lesionadaId

    results.weekendProgress = wp
    ev.set('results', results)
    app.save(ev)

    // Recibo de auditoria: quem mexeu, por quê e o que havia antes.
    try {
      const col = app.findCollectionByNameOrId('career_receipts')
      const rec = new Record(col)
      rec.set('career_id', careerId)
      rec.set('user_id', ev.getString('user_id'))
      rec.set('action_type', 'INJURY_LINEUP_GRID_REPAIR')
      rec.set('idempotency_key', 'INJURY_GRID_REPAIR_' + eventId)
      rec.set('payload', {
        evento: eventId,
        temporada: seasonId,
        rodada: rodadaEvento,
        motivo: 'piloto lesionado no grid de largada; substituído pelo reserva apto',
        lesao: { driverId: lesionadaId, retornoEtapa: retRound, retornoTemporada: retSeason },
        antes: antes,
        depois: vaga,
        autorizadoPor: 'dono, 15/11/2026',
      })
      rec.set('status', 'EXECUTED')
      app.save(rec)
    } catch (e) {
      console.log('[0101] aviso: recibo não gravado: ' + e)
    }

    console.log(
      '[0101] INJURY-LINEUP-GRID-REPAIR: vaga ' +
        (Number(vaga.gridPosition) || '?') +
        ' passou de ' +
        lesionadaId +
        ' para ' +
        substitutoId +
        '.',
    )
  },
  (app) => {
    try {
      const evs = app.findRecordsByFilter('season_events', 'id = "ilkre6cimccdfjz"', '', 1, 0)
      if (!evs || evs.length === 0) return
      const ev = evs[0]
      const results = JSON.parse(ev.getString('results') || '{}')
      const wp = results.weekendProgress
      if (!wp || !Array.isArray(wp.officialGrid)) return

      let mudou = false
      for (const g of wp.officialGrid) {
        if (g && g.driverId === 'pil_0003' && g.replacedDriverId === 'pil_0017') {
          g.driverId = 'pil_0017'
          g.driverName = 'Kaylee Countryman'
          g.driverShort = 'COU'
          delete g.isSubstitute
          delete g.replacedDriverId
          mudou = true
          break
        }
      }
      if (mudou) {
        results.weekendProgress = wp
        ev.set('results', results)
        app.save(ev)
        console.log('[0101 down] grid revertido para a titular.')
      }
    } catch (_) {}
  },
)
