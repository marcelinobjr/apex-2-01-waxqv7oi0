/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0089: SPRINT-PERSIST-02 — recupera e fixa os pontos da Sprint da R6 (2027)
 *
 * CONTEXTO DO ERRO (medido em 12/11/2026):
 * `advanceNextRound` (src/services/teamManagement.ts) SUBSTITUÍA `season_events.results`
 * inteiro ao fechar a rodada, em vez de mesclar. Consequência: ao final do GP, o
 * `homologatedSprintResult` e o `weekendProgress` gravados por `completeSprintRace()`
 * eram apagados do evento.
 *
 * Como o acumulador canônico (`seasonStandingsAccumulator`) reconstrói o Mundial a partir
 * dos artefatos do evento, os pontos da Sprint deixavam de existir para ele. O total que
 * ficava na tabela vinha do cálculo incremental dentro de `completeSprintRace` — que,
 * somado depois por uma reconstrução, produzia resíduo (nesta base, 29 pontos fantasmas
 * distribuídos na forma +7/+3/-2/-4/-5/-6/-8/-10/-10/-12/-19).
 *
 * A reconstrução de 0087 (correta quanto ao método: só artefato homologado) apagou junto
 * com o resíduo os 36 pontos legítimos da Sprint da R6.
 *
 * RECUPERAÇÃO — de onde vem o dado:
 * Não é estimativa. Os pontos estavam preservados no recibo da migração 0087
 * (`STANDINGS_REBUILD_2027_dz6x70tw5ce3vbr`): para cada piloto,
 *   pontos_da_sprint = pontos_antes_da_0087 − pontos_somente_corrida(6 GPs).
 * O resultado caiu EXATAMENTE no padrão regulamentar 8-7-6-5-4-3-2-1, sem sobra e sem
 * repetição de valor — o que confirma a leitura e descarta coincidência:
 *   P1 Rafael Câmara 8 · P2 Gabriel Bortoleto 7 · P3 Lando Norris 6 · P4 Charles Leclerc 5
 *   P5 Max Verstappen 4 · P6 Payton Westcott 3 · P7 Fernando Alonso 2 · P8 George Russell 1
 *
 * O QUE ESTA MIGRAÇÃO FAZ:
 * 1. Grava no evento da R6 um `homologatedSprintResult` reconstruído, marcado com
 *    `reconstructedFromReceipt: true` e `reconstructionNote`, contendo apenas o que se
 *    pode provar: classificação por pontos. NÃO inventa tempos, gaps, voltas ou DNF.
 * 2. Reconstrói o Mundial de pilotos e construtores dos 6 GPs somando a Sprint — assim
 *    os pontos passam a vir de artefato e sobrevivem a qualquer recálculo futuro.
 * 3. Idempotente pelo recibo SPRINT_PERSIST_02_R6_<careerId>.
 *
 * NÃO TOCA em: 2026, F2/F3, contratos, finanças, desgaste de peças, desgaste de motor
 * (o desgaste da sprint já havia sido registrado corretamente em recibos próprios) nem
 * em nenhum resultado de corrida.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const seasonYear = 2027
    const seasonId = 'pazg1cbqtqpk1tz'
    const eventId = '5juvk73o3vlw3vk'
    const round = 6
    const receiptKey = 'SPRINT_PERSIST_02_R6_' + careerId

    try {
      const existing = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
        '',
        1,
        0,
      )
      if (existing && existing.length > 0) {
        console.log('[0089] Recibo já existe. Recuperação já aplicada, pulando.')
        return
      }
    } catch (_) {}

    // Classificação da Sprint reconstruída (ponto comprovado pelo recibo de 0087)
    const SPRINT_R6 = [
      {
        position: 1,
        driverId: 'pil_0013',
        driverName: 'Rafael Câmara',
        teamId: 'team_0006',
        teamName: 'Audi',
        teamCode: 'AUD',
        points: 8,
      },
      {
        position: 2,
        driverId: 'pil_0009',
        driverName: 'Gabriel Bortoleto',
        teamId: 'team_0006',
        teamName: 'Audi',
        teamCode: 'AUD',
        points: 7,
      },
      {
        position: 3,
        driverId: 'pil_0057',
        driverName: 'Lando Norris',
        teamId: 'team_0002',
        teamName: 'McLaren',
        teamCode: 'MCL',
        points: 6,
      },
      {
        position: 4,
        driverId: 'pil_0048',
        driverName: 'Charles Leclerc',
        teamId: 'team_0003',
        teamName: 'Ferrari',
        teamCode: 'FER',
        points: 5,
      },
      {
        position: 5,
        driverId: 'pil_0078',
        driverName: 'Max Verstappen',
        teamId: 'team_0004',
        teamName: 'Red Bull Racing',
        teamCode: 'RBR',
        points: 4,
      },
      {
        position: 6,
        driverId: 'pil_0080',
        driverName: 'Payton Westcott',
        teamId: 'team_0001',
        teamName: 'Mercedes',
        teamCode: 'MER',
        points: 3,
      },
      {
        position: 7,
        driverId: 'pil_0002',
        driverName: 'Fernando Alonso',
        teamId: 'team_0005',
        teamName: 'Aston Martin',
        teamCode: 'AMR',
        points: 2,
      },
      {
        position: 8,
        driverId: 'pil_0069',
        driverName: 'George Russell',
        teamId: 'team_0001',
        teamName: 'Mercedes',
        teamCode: 'MER',
        points: 1,
      },
    ]

    const pointsDistributed = {}
    for (let i = 0; i < SPRINT_R6.length; i++) {
      pointsDistributed[SPRINT_R6[i].driverId] = SPRINT_R6[i].points
    }

    // ---------- 1. Fixar o artefato da Sprint no evento ----------
    // APEX-DB-01 (07/12/2026): recuperação ONE-OFF dos pontos da Sprint da R6 de
    // uma carreira específica. Em outra instância o evento não existe e o
    // findRecordById lançava exceção, derrubando o lote de migrações.
    // Sem o evento, não há o que recuperar: sair limpo.
    let ev
    try {
      ev = app.findRecordById('season_events', eventId)
    } catch (_) {
      console.log(
        '[0089] Evento ' +
          eventId +
          ' não existe nesta instância — recuperação não aplicável. Nada a fazer.',
      )
      return
    }
    let results = {}
    try {
      results = JSON.parse(ev.getString('results') || '{}')
    } catch (_) {
      results = {}
    }

    const jaTemSprint =
      results.homologatedSprintResult && results.homologatedSprintResult.status === 'HOMOLOGATED'

    if (!jaTemSprint) {
      results.homologatedSprintResult = {
        careerId: careerId,
        seasonId: seasonId,
        eventId: eventId,
        round: round,
        sessionType: 'SPRINT',
        status: 'HOMOLOGATED',
        trackName: ev.getString('track_name'),
        winnerDriverId: 'pil_0013',
        podiumDriverIds: ['pil_0013', 'pil_0009', 'pil_0057'],
        pointsDistributed: pointsDistributed,
        classification: SPRINT_R6,
        reconstructedFromReceipt: true,
        reconstructionNote:
          'Resultado da Sprint perdido no fechamento da rodada (results era substituído em vez de mesclado). ' +
          'Pontos recuperados do recibo STANDINGS_REBUILD_2027_dz6x70tw5ce3vbr e conferidos contra o padrão ' +
          'regulamentar 8-7-6-5-4-3-2-1. Tempos de volta, gaps e status de DNF não são recuperáveis e não foram inventados. ' +
          'Migração 0089 de 12/11/2026.',
        homologatedAt: new Date().toISOString(),
      }
      ev.set('results', results)
      app.save(ev)
      console.log('[0089] homologatedSprintResult reconstruído gravado no evento da R6.')
    } else {
      console.log('[0089] Evento já possui homologatedSprintResult. Não sobrescrevo.')
    }

    // ---------- 2. Reconstruir o Mundial dos 6 GPs + Sprint ----------
    const season = app.findRecordById('seasons', seasonId)
    const events = app.findRecordsByFilter(
      'season_events',
      'season_id = "' + seasonId + '"',
      '+round',
      100,
      0,
    )

    // Recibos oficiais EXECUTED desta temporada
    const officialRounds = {}
    try {
      const receipts = app.findRecordsByFilter(
        'career_receipts',
        'career_id = "' +
          careerId +
          '" && idempotency_key ~ "RACE_OFFICIAL_' +
          careerId +
          '_' +
          seasonId +
          '_R"',
        '+created',
        200,
        0,
      )
      const marker = 'RACE_OFFICIAL_' + careerId + '_' + seasonId + '_R'
      for (let i = 0; i < receipts.length; i++) {
        if (receipts[i].getString('status') !== 'EXECUTED') continue
        const k = receipts[i].getString('idempotency_key') || ''
        if (k.indexOf(marker) === 0) {
          const n = parseInt(k.substring(marker.length), 10)
          if (!isNaN(n)) officialRounds[n] = true
        }
      }
    } catch (_) {}

    const drivers = {}
    const constructors = {}
    const porRodada = []

    for (let i = 0; i < events.length; i++) {
      const e = events[i]
      const r = e.getInt('round')
      if (!officialRounds[r]) continue
      let res = null
      try {
        res = JSON.parse(e.getString('results') || '{}')
      } catch (_) {
        continue
      }
      const race = res.homologatedResult
      if (!race || race.status !== 'HOMOLOGATED') continue

      const cls = race.classification || []
      const teamDoPiloto = {}
      for (let c = 0; c < cls.length; c++) {
        teamDoPiloto[cls[c].driverId] = {
          teamId: cls[c].teamId || '',
          teamName: cls[c].teamName || '',
          teamCode: cls[c].teamCode || '',
        }
      }

      // GP
      for (let c = 0; c < cls.length; c++) {
        const x = cls[c]
        const id = x.driverId
        if (!id) continue
        const pts = Number(x.points) || 0
        const ref = teamDoPiloto[id] || { teamId: '', teamName: '', teamCode: '' }
        const v = id === race.winnerDriverId ? 1 : 0
        const p = (race.podiumDriverIds || []).indexOf(id) >= 0 ? 1 : 0
        if (!drivers[id]) {
          drivers[id] = {
            driverId: id,
            driverName: x.driverName || id,
            teamId: ref.teamId,
            teamName: ref.teamName,
            points: 0,
            wins: 0,
            podiums: 0,
          }
        }
        drivers[id].points += pts
        drivers[id].wins += v
        drivers[id].podiums += p
        if (x.driverName) drivers[id].driverName = x.driverName
        if (ref.teamId) {
          drivers[id].teamId = ref.teamId
          drivers[id].teamName = ref.teamName
        }
      }
      for (let c = 0; c < cls.length; c++) {
        const x = cls[c]
        const ref = teamDoPiloto[x.driverId]
        if (!ref || !ref.teamId) continue
        const pts = Number(x.points) || 0
        const v = x.driverId === race.winnerDriverId ? 1 : 0
        const p = (race.podiumDriverIds || []).indexOf(x.driverId) >= 0 ? 1 : 0
        if (!constructors[ref.teamId]) {
          constructors[ref.teamId] = {
            teamId: ref.teamId,
            teamName: ref.teamName,
            teamCode: ref.teamCode,
            points: 0,
            wins: 0,
            podiums: 0,
          }
        }
        constructors[ref.teamId].points += pts
        constructors[ref.teamId].wins += v
        constructors[ref.teamId].podiums += p
      }

      // Sprint homologada (agora presente no evento da R6)
      const sp = res.homologatedSprintResult
      let sprintPontuou = false
      if (sp && sp.status === 'HOMOLOGATED') {
        const dist = sp.pointsDistributed || {}
        const ids = Object.keys(dist)
        for (let s = 0; s < ids.length; s++) {
          const id = ids[s]
          const pts = Number(dist[id]) || 0
          if (pts <= 0) continue
          sprintPontuou = true
          if (!drivers[id]) {
            drivers[id] = {
              driverId: id,
              driverName: id,
              teamId: '',
              teamName: '',
              points: 0,
              wins: 0,
              podiums: 0,
            }
          }
          drivers[id].points += pts
          const ref = teamDoPiloto[id]
          if (ref && ref.teamId) {
            if (!constructors[ref.teamId]) {
              constructors[ref.teamId] = {
                teamId: ref.teamId,
                teamName: ref.teamName,
                teamCode: ref.teamCode,
                points: 0,
                wins: 0,
                podiums: 0,
              }
            }
            constructors[ref.teamId].points += pts
          }
        }
      }

      porRodada.push({
        round: r,
        pontosGP: cls.reduce(function (s, x) {
          return s + (Number(x.points) || 0)
        }, 0),
        sprintPontuou: sprintPontuou,
        sprintPontos: sprintPontuou
          ? Object.keys(sp.pointsDistributed || {}).reduce(function (s, k) {
              return s + (Number(sp.pointsDistributed[k]) || 0)
            }, 0)
          : 0,
      })
    }

    if (Object.keys(drivers).length === 0) {
      console.log('[0089] Nenhum piloto agregado. Abortando sem alterar standings.')
      return
    }

    const listaP = Object.keys(drivers).map(function (k) {
      return drivers[k]
    })
    listaP.sort(function (a, b) {
      return b.points - a.points || b.wins - a.wins || b.podiums - a.podiums
    })
    const listaC = Object.keys(constructors).map(function (k) {
      return constructors[k]
    })
    listaC.sort(function (a, b) {
      return b.points - a.points || b.wins - a.wins || b.podiums - a.podiums
    })

    let antesP = []
    try {
      antesP = JSON.parse(season.getString('drivers_standings') || '[]')
    } catch (_) {}
    const antesPorId = {}
    for (let i = 0; i < antesP.length; i++) {
      if (antesP[i] && antesP[i].driverId) antesPorId[antesP[i].driverId] = antesP[i].points
    }
    const deltas = []
    for (let i = 0; i < listaP.length; i++) {
      const d = listaP[i]
      if (antesPorId[d.driverId] !== d.points) {
        deltas.push({
          driverId: d.driverId,
          driverName: d.driverName,
          de: antesPorId[d.driverId] === undefined ? null : antesPorId[d.driverId],
          para: d.points,
        })
      }
    }

    season.set('drivers_standings', listaP)
    season.set('constructors_standings', listaC)
    app.save(season)

    // ---------- 3. Recibo ----------
    const col = app.findCollectionByNameOrId('career_receipts')
    const rec = new Record(col)
    rec.set('career_id', careerId)
    rec.set('user_id', season.getString('user_id') || 'system')
    rec.set('action_type', 'SPRINT_PERSIST')
    rec.set('idempotency_key', receiptKey)
    rec.set('status', 'EXECUTED')
    rec.set('payload', {
      acao: 'SPRINT_PERSIST_02',
      motivo:
        'advanceNextRound substituía season_events.results inteiro e apagava homologatedSprintResult; pontos de sprint não chegavam ao acumulador',
      sprintRecuperada: {
        round: round,
        evento: eventId,
        classificacao: SPRINT_R6,
        totalPontos: 36,
        fonte: 'recibo STANDINGS_REBUILD_2027_dz6x70tw5ce3vbr + padrão 8-7-6-5-4-3-2-1',
        naoRecuperavel: 'tempos de volta, gaps, voltas de DNF',
      },
      rodadas: porRodada,
      deltasAplicados: deltas,
      totalPontosPilotos: listaP.reduce(function (s, d) {
        return s + d.points
      }, 0),
      executadoEm: new Date().toISOString(),
    })
    app.save(rec)

    console.log('[0089] SPRINT-PERSIST-02 aplicado: sprint da R6 fixada e Mundial reconstruído.')
  },
  (app) => {
    try {
      const r = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "SPRINT_PERSIST_02_R6_dz6x70tw5ce3vbr"',
        '',
        1,
        0,
      )
      if (r && r.length > 0) app.delete(r[0])
    } catch (_) {}
  },
)
