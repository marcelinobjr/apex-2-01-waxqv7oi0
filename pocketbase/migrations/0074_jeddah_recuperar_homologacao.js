// pocketbase/migrations/0073_jeddah_recuperar_homologacao.js
// JEDDAH-RACE-RECOVERY — homologa o GP de Jeddah (round 5) que ficou em SCHEDULED.
//
// SITUAÇÃO (medida, não suposta):
//   - Evento z3dush598d2ooix, round 5, career dz6x70tw5ce3vbr, season pazg1cbqtqpk1tz
//   - results.interactiveSessionState: isFinished=true, 50/50 voltas, 22 pilotos
//   - status: SCHEDULED; sem raceResults e sem homologatedResult
//   - Nenhum recibo de desgaste de corrida para este evento
//
// O QUE FAZ:
//   1. Homologa a classificação a partir do estado JÁ PERSISTIDO (sem re-simular),
//      usando exatamente as regras do jogo: FINISHED por tempo, DNF por volta de
//      saída, DNS ao final; regra dos 90%; pontos FIA; +1 volta rápida no top 10.
//   2. Inclui o 22º piloto (Payton Westcott, DNF por colisão na volta 23) como NC.
//   3. Aplica o desgaste da corrida UMA vez, com recibo por componente (idempotente).
//      Motores ficam de fora (têm regra própria, processEngineWearForEvent).
//   4. Grava o recibo RACE_OFFICIAL_..._R5 para o agregador de campeonato contar a rodada.
//   5. Soma os pontos nas classificações existentes e avança current_round para 6.
//   6. Marca o evento COMPLETED e limpa interactiveSessionState (como o fluxo normal).
//
// NÃO TOCA EM: outros eventos, resultados de outras rodadas, regras esportivas.
// IDEMPOTENTE: se já existir recibo RACE_COMPLETED_..._R5, não repete nada.

const CAREER = 'dz6x70tw5ce3vbr'
const EVENT = 'z3dush598d2ooix'
const SEASON = 'pazg1cbqtqpk1tz'
const ROUND = 5

migrate(
  (app) => {
    // ---------- utilidades ----------
    function decodifica(v) {
      try {
        if (v === null || v === undefined) return null
        if (typeof v === 'string') {
          const t = v.trim()
          if (t.charAt(0) === '[' || t.charAt(0) === '{') {
            try {
              return JSON.parse(t)
            } catch (_) {
              return v
            }
          }
          return v
        }
        if (Array.isArray(v)) {
          let atual = v
          for (let camada = 0; camada < 3; camada++) {
            if (!Array.isArray(atual) || atual.length === 0) break
            if (typeof atual[0] !== 'number') break
            let s = ''
            for (let i = 0; i < atual.length; i++) s += String.fromCharCode(Number(atual[i]) & 0xff)
            let parsed
            try {
              parsed = JSON.parse(s)
            } catch (_) {
              return s
            }
            atual = parsed
            if (atual !== null && typeof atual === 'object') return atual
          }
          return atual
        }
        return v
      } catch (_) {
        return null
      }
    }

    // checksum idêntico a computeResultChecksum (hash 32-bit estilo JS)
    function checksum(sessionType, eventId, round, classificacao) {
      const resumo = classificacao
        .map(function (c) {
          return (
            c.position +
            ':' +
            c.driverId +
            ':' +
            c.status +
            ':' +
            (c.classificationStatus || (c.status === 'FINISHED' ? 'CLASSIFIED' : 'NC')) +
            ':' +
            c.totalTimeS +
            ':' +
            c.points +
            ':' +
            (c.dnfLap || 0)
          )
        })
        .join('|')
      const raw = sessionType + '_' + eventId + '_R' + round + '_' + resumo
      let hash = 0
      for (let i = 0; i < raw.length; i++) {
        const ch = raw.charCodeAt(i)
        hash = (hash << 5) - hash + ch
        hash |= 0
      }
      return 'CHK_' + Math.abs(hash).toString(16).padStart(8, '0')
    }

    // ---------- idempotência ----------
    try {
      const ja = app.findFirstRecordByData(
        'career_receipts',
        'idempotency_key',
        'RACE_COMPLETED_' + CAREER + '_' + EVENT,
      )
      if (ja) {
        console.log('[0073] Jeddah já foi recuperado antes. Nada a fazer.')
        return
      }
    } catch (_) {
      // não existe: prossegue
    }

    // ---------- carregar evento e estado ----------
    // APEX-DB-01 (07/12/2026): recuperação ONE-OFF de uma carreira específica
    // (dz6x70tw5ce3vbr). Em outra instância esse evento não existe e o
    // findRecordById lançava exceção, derrubando o lote de migrações. Sem o
    // registro, não há o que recuperar: sair limpo.
    let ev
    try {
      ev = app.findRecordById('season_events', EVENT)
    } catch (_) {
      console.log(
        '[0073] Evento ' +
          EVENT +
          ' não existe nesta instância — recuperação não aplicável. Nada a fazer.',
      )
      return
    }

    // user_id é obrigatório em career_receipts: usa o dono da carreira.
    let DONO = ''
    try {
      const carreira = app.findRecordById('careers', CAREER)
      DONO = carreira.getString('user_id')
    } catch (_) {}
    if (!DONO) {
      console.log('[0073] ERRO: nao foi possivel identificar o dono da carreira. Abortado.')
      return
    }

    const results = decodifica(ev.get('results')) || {}
    const inter = results.interactiveSessionState || {}
    const drivers = Array.isArray(inter.drivers) ? inter.drivers : []
    const hist = Array.isArray(inter.lapClassificationHistory) ? inter.lapClassificationHistory : []
    const ultima = hist.length > 0 ? hist[hist.length - 1] : null
    const ordem = ultima ? ultima.order || ultima.classification || ultima.standings || [] : []

    if (ordem.length === 0) {
      console.log('[0073] ERRO: ordem final ausente. Recuperação abortada.')
      return
    }

    const totalLaps = Number(inter.totalLaps) || 50
    const fast = inter.fastestLap || null

    // mapa dos pilotos
    const mapa = {}
    for (const d of drivers) {
      if (d && d.driverId) mapa[String(d.driverId)] = d
    }

    // ---------- montar entradas (21 da ordem + quem faltou) ----------
    const porId = {}
    for (const o of ordem) porId[String(o.driverId)] = o

    const entradas = []
    for (const d of drivers) {
      const id = String(d.driverId || '')
      if (!id) continue
      const o = porId[id]
      const st = String(d.status || 'FINISHED')
      let status = 'FINISHED'
      if (st.indexOf('DNF') === 0)
        status = st.indexOf('COLLISION') >= 0 ? 'DNF_COLLISION' : 'DNF_MECHANICAL'
      else if (st === 'DNS') status = 'DNS'

      entradas.push({
        driverId: id,
        info: d,
        status: status,
        tempo: o ? Number(o.totalAccumulatedTimeS) || 0 : 0,
        voltas: o ? Number(o.lapsCompleted) || 0 : status === 'FINISHED' ? totalLaps : 0,
        dnfLap: d.dnfLap === undefined || d.dnfLap === null ? null : Number(d.dnfLap),
        naOrdem: Boolean(o),
      })
    }

    // ---------- ordenação canônica ----------
    const finished = entradas
      .filter(function (e) {
        return e.status === 'FINISHED'
      })
      .sort(function (a, b) {
        return a.tempo - b.tempo
      })
    const dnfs = entradas
      .filter(function (e) {
        return e.status.indexOf('DNF') === 0
      })
      .sort(function (a, b) {
        return (b.dnfLap || 0) - (a.dnfLap || 0)
      })
    const dnss = entradas
      .filter(function (e) {
        return e.status === 'DNS'
      })
      .sort(function (a, b) {
        return 99
      })
    const final = finished.concat(dnfs).concat(dnss)

    const vencedorLaps = finished.length > 0 ? finished[0].voltas : totalLaps
    const minimo90 = Math.ceil(vencedorLaps * 0.9)
    const tempoVencedor = finished.length > 0 ? finished[0].tempo : 0

    // ---------- pontos FIA ----------
    const PONTOS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]
    const pontosDistribuidos = {}
    const vencedorId = finished.length > 0 ? finished[0].driverId : ''
    const podium = []

    const classificacao = []
    for (let i = 0; i < final.length; i++) {
      const e = final[i]
      const pos = i + 1
      const ehDns = e.status === 'DNS'
      const classificado = !ehDns && e.voltas >= minimo90

      let pts = 0
      let bonus = false
      if (classificado && pos <= 10) {
        pts = PONTOS[pos - 1]
        if (fast && fast.driverId === e.driverId) {
          pts += 1
          bonus = true
        }
      }
      if (pts > 0) pontosDistribuidos[e.driverId] = pts
      if (pos <= 3 && e.status === 'FINISHED') podium.push(e.driverId)

      classificacao.push({
        position: pos,
        driverId: e.driverId,
        driverName: String(e.info.driverName || ''),
        driverShort: String(e.info.driverShort || ''),
        teamId: String(e.info.teamId || ''),
        teamName: String(e.info.teamName || ''),
        teamCode: String(e.info.teamCode || ''),
        teamColor: String(e.info.teamColor || ''),
        isPlayerTeam: Boolean(e.info.isPlayerTeam),
        totalTimeS: Math.round(e.tempo * 1000) / 1000,
        gapToWinnerS:
          e.status === 'FINISHED' ? Math.round((e.tempo - tempoVencedor) * 1000) / 1000 : 0,
        status: e.status,
        classificationStatus: classificado ? 'CLASSIFIED' : 'NC',
        classified: classificado,
        dnfReason: e.info.dnfReason || undefined,
        dnfLap: e.dnfLap === null ? undefined : e.dnfLap,
        lapsCompleted: e.voltas,
        points: pts,
        hasFastestLapBonus: bonus,
        pitStopsCount: Number(e.info.pitStopsCount) || 0,
      })
    }

    const chave = 'OFFICIAL_RESULT_HOMOLOGATED_' + CAREER + '_' + EVENT + '_RACE'
    const homologado = {
      officialResultId: chave,
      eventId: EVENT,
      careerId: CAREER,
      seasonId: SEASON,
      round: ROUND,
      sessionType: 'RACE',
      circuitId: ev.getString('circuit_id'),
      trackName: ev.getString('track_name'),
      status: 'HOMOLOGATED',
      homologatedAt: new Date().toISOString(),
      checksum: checksum('RACE', EVENT, ROUND, classificacao),
      idempotencyKey: chave,
      winnerDriverId: vencedorId,
      fastestLap: fast
        ? {
            driverId: String(fast.driverId || ''),
            driverName: String(fast.driverName || ''),
            teamName: String(fast.teamName || ''),
            lap: Number(fast.lap) || 0,
            timeS: Number(fast.timeS) || 0,
          }
        : undefined,
      podiumDriverIds: podium,
      pointsDistributed: pontosDistribuidos,
      classification: classificacao,
      totalLaps: totalLaps,
    }

    // ---------- desgaste da corrida (uma vez, com recibo) ----------
    let pecasDesgastadas = 0
    try {
      let circuito = null
      try {
        circuito = app.findRecordById('circuits', ev.getString('circuit_id'))
      } catch (_) {}
      const lapKm = circuito ? Number(circuito.getFloat('extensaoKm')) || 5.2 : 5.2
      const voltasCircuito = circuito ? Number(circuito.getInt('voltas')) || totalLaps : totalLaps

      const comps = app.findRecordsByFilter(
        'car_components',
        "career_id = '" + CAREER + "' && is_installed = true",
        '',
        200,
        0,
      )

      for (const comp of comps) {
        const tipo = comp.getString('component_type')
        if (tipo === 'engine') continue // regra própria de motor: não aplicar aqui

        const compId = comp.id
        const chaveRecibo = 'RACE_WEAR_' + CAREER + '_' + EVENT + '_' + compId
        let jaTem = false
        try {
          jaTem = Boolean(
            app.findFirstRecordByData('career_receipts', 'idempotency_key', chaveRecibo),
          )
        } catch (_) {}
        if (jaTem) continue

        const driverId = comp.getString('driver_id')
        const res = classificacao.find(function (c) {
          return c.driverId === driverId
        })

        let voltasFeitas = voltasCircuito
        if (res) {
          if (res.status === 'DNS') voltasFeitas = 0
          else if (String(res.status).indexOf('DNF') === 0) voltasFeitas = Number(res.dnfLap) || 0
        }
        const kmEfetivos = Math.round(voltasFeitas * lapKm * 10) / 10
        if (kmEfetivos <= 0) continue

        const ratio = Math.min(1, voltasFeitas / voltasCircuito)
        const desgasteCheio = tipo === 'brakes' ? 9 : 6
        const desgaste = Math.max(1, Math.round(desgasteCheio * ratio))

        const antes = comp.getFloat('condition_pct')
        const depois = Math.max(0, antes - desgaste)
        const kmAntes = comp.getFloat('mileage_km')

        comp.set('condition_pct', depois)
        comp.set('mileage_km', Math.round((kmAntes + kmEfetivos) * 10) / 10)
        app.save(comp)

        const rec = new Record(app.findCollectionByNameOrId('career_receipts'))
        rec.set('career_id', CAREER)
        rec.set('user_id', DONO)
        rec.set('action_type', 'COMPONENT_USAGE_RECORDED')
        rec.set('idempotency_key', chaveRecibo)
        rec.set('payload', {
          componentId: compId,
          componentType: tipo,
          sessionType: 'RACE',
          eventId: EVENT,
          distanceKm: kmEfetivos,
          wearDelta: desgaste,
          conditionBefore: antes,
          conditionAfter: depois,
          recovery: true,
        })
        rec.set('status', 'EXECUTED')
        try {
          app.save(rec)
          pecasDesgastadas++
        } catch (errRec) {
          console.log('[0073] aviso ao gravar recibo de desgaste: ' + errRec)
        }
      }
    } catch (errWear) {
      console.log('[0073] aviso: desgaste não aplicado por completo: ' + errWear)
    }

    // ---------- gravar evento: resultado + status ----------
    ev.set('status', 'COMPLETED')
    const novoResults = {
      raceWinnerDriverId: vencedorId,
      fastestLapDriverId: fast ? String(fast.driverId || '') : '',
      podiumDriverIds: podium,
      pointsDistributed: pontosDistribuidos,
      raceResults: classificacao.map(function (c) {
        return {
          position: c.position,
          driverId: c.driverId,
          driverName: c.driverName,
          teamName: c.teamName,
          totalTimeS: c.totalTimeS,
          gapToWinnerS: c.gapToWinnerS,
          status: c.status,
          classificationStatus: c.classificationStatus,
          classified: c.classified,
          points: c.points,
          pitStopsCount: c.pitStopsCount,
        }
      }),
      fastestLapDetails: fast || undefined,
      homologatedResult: homologado,
      interactiveSessionState: null,
    }
    ev.set('results', novoResults)
    app.save(ev)
    console.log(
      '[0073] Jeddah homologado: ' +
        classificacao.length +
        ' pilotos, vencedor ' +
        vencedorId +
        ', ' +
        pecasDesgastadas +
        ' pecas desgastadas.',
    )

    // ---------- recibo oficial (faz o agregador contar a rodada) ----------
    const recOficial = new Record(app.findCollectionByNameOrId('career_receipts'))
    recOficial.set('career_id', CAREER)
    recOficial.set('user_id', DONO)
    recOficial.set('action_type', 'RACE_COMPLETED')
    recOficial.set('idempotency_key', 'RACE_OFFICIAL_' + CAREER + '_' + SEASON + '_R' + ROUND)
    recOficial.set('payload', {
      round: ROUND,
      eventId: EVENT,
      winner: vencedorId,
      recovered: true,
      recoveredAt: new Date().toISOString(),
      reason: 'Fechamento nao consolidou; recuperado do estado persistido sem re-simular.',
    })
    recOficial.set('status', 'EXECUTED')
    app.save(recOficial)

    const recConclusao = new Record(app.findCollectionByNameOrId('career_receipts'))
    recConclusao.set('career_id', CAREER)
    recConclusao.set('user_id', DONO)
    recConclusao.set('action_type', 'RACE_COMPLETED')
    recConclusao.set('idempotency_key', 'RACE_COMPLETED_' + CAREER + '_' + EVENT)
    recConclusao.set('payload', {
      round: ROUND,
      eventId: EVENT,
      winner: vencedorId,
      recovered: true,
      recoveredAt: new Date().toISOString(),
    })
    recConclusao.set('status', 'EXECUTED')
    app.save(recConclusao)

    // ---------- atualizar classificações (soma a rodada) ----------
    try {
      const season = app.findRecordById('seasons', SEASON)
      const ds = decodifica(season.get('drivers_standings')) || []
      const cs = decodifica(season.get('constructors_standings')) || []

      // Pilotos
      for (const c of classificacao) {
        const pts = Number(c.points) || 0
        const ehVencedor = c.driverId === vencedorId
        const ehPodio = podium.indexOf(c.driverId) >= 0
        let achou = false
        for (const linha of ds) {
          if (linha.driverId === c.driverId) {
            linha.points = (Number(linha.points) || 0) + pts
            if (ehVencedor) linha.wins = (Number(linha.wins) || 0) + 1
            if (ehPodio) linha.podiums = (Number(linha.podiums) || 0) + 1
            achou = true
            break
          }
        }
        if (!achou && (pts > 0 || ehPodio)) {
          ds.push({
            driverId: c.driverId,
            driverName: c.driverName,
            teamId: c.teamId,
            teamName: c.teamName,
            points: pts,
            wins: ehVencedor ? 1 : 0,
            podiums: ehPodio ? 1 : 0,
          })
        }
      }
      ds.sort(function (a, b) {
        return b.points - a.points || b.wins - a.wins
      })

      // Construtores: pontos por equipe nesta rodada
      const porEquipe = {}
      for (const c of classificacao) {
        if (!c.teamId) continue
        if (!porEquipe[c.teamId]) porEquipe[c.teamId] = { pts: 0, wins: 0, podios: 0 }
        porEquipe[c.teamId].pts += Number(c.points) || 0
        if (c.driverId === vencedorId) porEquipe[c.teamId].wins++
        if (podium.indexOf(c.driverId) >= 0) porEquipe[c.teamId].podios++
      }
      for (const teamId of Object.keys(porEquipe)) {
        const dados = porEquipe[teamId]
        let achou = false
        for (const linha of cs) {
          if (linha.teamId === teamId) {
            linha.points = (Number(linha.points) || 0) + dados.pts
            linha.wins = (Number(linha.wins) || 0) + dados.wins
            linha.podiums = (Number(linha.podiums) || 0) + dados.podios
            achou = true
            break
          }
        }
        if (!achou) {
          const ref = classificacao.find(function (c) {
            return c.teamId === teamId
          })
          cs.push({
            teamId: teamId,
            teamName: ref ? ref.teamName : teamId,
            teamCode: ref ? ref.teamCode : '',
            points: dados.pts,
            wins: dados.wins,
            podiums: dados.podios,
          })
        }
      }
      cs.sort(function (a, b) {
        return b.points - a.points || b.wins - a.wins
      })

      const proxima = (season.getInt('current_round') || ROUND) + 1
      season.set('drivers_standings', ds)
      season.set('constructors_standings', cs)
      season.set('current_round', Math.min(proxima, season.getInt('total_rounds') || 24))
      season.set(
        'status',
        proxima > (season.getInt('total_rounds') || 24) ? 'COMPLETED' : 'IN_PROGRESS',
      )
      app.save(season)
      console.log('[0073] temporada avancada para a rodada ' + proxima + '.')
    } catch (errSeason) {
      console.log('[0073] aviso ao atualizar temporada: ' + errSeason)
    }

    console.log('[0073] recuperacao de Jeddah concluida.')
  },
  (app) => {
    // Down: não desfaz a homologação — o resultado é legítimo (corrida do jogador).
    console.log('[0073] down: homologacao mantida (o resultado representa a corrida real).')
  },
)
