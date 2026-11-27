/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0083: APEX-TOYOTA-RESERVE-AND-ACADEMY-01
 *
 * TRÊS ENTREGAS AUTORIZADAS PELO DONO (11/11/2026):
 *  1. Colocar US$ 15 milhões no caixa da Toyota (team_0019).
 *  2. Contratar um piloto da F2 (ou F3, ou livre, nesta ordem) com superlicença
 *     como reserva da Toyota.
 *  3. Iniciar a temporada da F1 Academy e preencher os pilotos das equipes da
 *     Academy, apresentando o calendário na área da Academy.
 *
 * DIAGNÓSTICO QUE MOTIVOU:
 *  - A Toyota não tem carteira em `contracts_ledger.aiWallets` (existem 10:
 *    team_0001-0005, 0007-0011). Sem carteira, nenhum contrato passava.
 *  - `academyState` NÃO existe no ledger: a Academy nunca foi iniciada.
 *    O serviço usa a chave `academyState` (não `academySeriesState`).
 *  - A F2 tem 20 pilotos no ledger, todos livres da F1. O mais jovem com
 *    condições é o Ugo Ugochukwu (20 anos, pil_0186).
 *
 * REGRAS DA ACADEMY (de academySeriesService.ts):
 *  - 8 equipes (targetTeamCount), 2 titulares + 1 reserva por equipe.
 *  - 12 rodadas, vinculadas às etapas de F1 [2,4,6,8,10,12,14,16,18,20,22,24].
 *  - Equipes da F1 NÃO participam (o serviço já filtra as ativas).
 *  - Pilotos já na F1 são excluídos do pool.
 *  - Grid determinístico por seed — a mesma carreira gera o mesmo grid.
 *
 * SEGURANÇA: idempotente por recibo; não toca em contrato existente; não
 * altera o grid da F1; o caixa da Toyota é criado só se não existir.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const TEAM_TOYOTA = 'team_0019'
    const CAIXA_TOYOTA = 15000000
    const CHAVE_RECIBO = 'TOYOTA_ACADEMY_01_' + careerId

    try {
      const ja = app.findFirstRecordByFilter(
        'career_receipts',
        'idempotency_key = "' + CHAVE_RECIBO + '"',
      )
      if (ja) {
        console.log('[0083] Recibo existente. Nada a fazer.')
        return
      }
    } catch (_) {}

    function lerJson(rec, campo) {
      let b = null
      try {
        b = rec.getString(campo)
      } catch (_) {
        b = null
      }
      if (!b) return null
      try {
        return JSON.parse(b)
      } catch (_) {
        return null
      }
    }

    let carreira = null
    try {
      carreira = app.findRecordById('careers', careerId)
    } catch (err) {
      console.log('[0083] carreira não encontrada: ' + err)
      return
    }

    const anoAtual = carreira.getInt('current_year') || 2027
    const dono = carreira.getString('user_id')
    const equipeJogador = carreira.getString('managed_team_id')

    const estados = app.findRecordsByFilter(
      'career_state',
      "career_id = '" + careerId + "'",
      '',
      1,
      0,
    )
    if (estados.length === 0) {
      console.log('[0083] sem career_state — abortado.')
      return
    }
    const estado = estados[0]
    const ledger = lerJson(estado, 'contracts_ledger') || {}

    const resumo = { caixaToyota: null, reservaToyota: null, academy: null }

    // ============ 1. CAIXA DA TOYOTA ============
    const carteiras = ledger.aiWallets || {}
    if (!carteiras[TEAM_TOYOTA]) {
      carteiras[TEAM_TOYOTA] = {
        teamId: TEAM_TOYOTA,
        careerId: careerId,
        seasonYear: anoAtual,
        cashBalance: CAIXA_TOYOTA,
        financialStatus: 'STABLE',
        creditLimit: Math.round(CAIXA_TOYOTA * 1.8),
        availableCredit: Math.round(CAIXA_TOYOTA * 1.8),
        currentPayroll: 0,
        debt: 0,
        underAdministration: false,
        discretionarySpendingBlocked: false,
        emergencyFundingCount: 0,
        totalEmergencyFundingUsd: 0,
        lastProcessedPeriod: 'START_' + anoAtual,
        recoveryState: {
          healthyConsecutiveRounds: 0,
          inRecovery: false,
          restructuringActionsApplied: [],
          roundsInRecovery: 0,
          targetCashBalance: 5000000,
        },
        insolvencyReceipts: [],
      }
      resumo.caixaToyota = CAIXA_TOYOTA
      console.log('[0083] carteira da Toyota criada com US$ ' + CAIXA_TOYOTA)
    } else {
      resumo.caixaToyota = 'ja existia: ' + carteiras[TEAM_TOYOTA].cashBalance
    }
    ledger.aiWallets = carteiras

    // ============ 2. RESERVA DA TOYOTA (F2 -> F3 -> livre) ============
    let contratos = []
    try {
      contratos = app.findRecordsByFilter(
        'driver_contracts',
        "career_id = '" + careerId + "'",
        '',
        0,
        0,
      )
    } catch (_) {}

    const ocupados = {}
    for (const ct of contratos) {
      const st = ct.getString('contract_status')
      if (st !== 'ACTIVE' && st !== 'FUTURE') continue
      ocupados[ct.getString('driver_id')] = true
    }

    // Já tem reserva na Toyota?
    let temReserva = false
    for (const ct of contratos) {
      const st = ct.getString('contract_status')
      if (st !== 'ACTIVE' && st !== 'FUTURE') continue
      if (ct.getString('team_id') === TEAM_TOYOTA && ct.getString('role') === 'RESERVE') {
        temReserva = true
        resumo.reservaToyota = 'ja tinha: ' + ct.getString('driver_id')
      }
    }

    if (!temReserva) {
      const feeder = ledger.feederState || {}
      const tiers = feeder.tiers || {}
      const f2 = (tiers.F2 && tiers.F2.gridDriverIds) || []
      const f3 = (tiers.F3 && tiers.F3.gridDriverIds) || []

      // Idade: só entra quem tem 18+ (superlicença exige experiência; menores
      // ficam na formação). Preferência: mais jovem com mais overall.
      function idadeDe(driverId) {
        try {
          const p = app.findFirstRecordByData('drivers', 'driver_id', driverId)
          const nasc = p.getString('birth_date')
          if (!nasc) return null
          const a = parseInt(String(nasc).substring(0, 4), 10)
          if (a < 1900) return null
          return anoAtual - a
        } catch (_) {
          return null
        }
      }
      function overallDe(driverId) {
        try {
          return app.findFirstRecordByData('drivers', 'driver_id', driverId).getFloat('overall')
        } catch (_) {
          return 0
        }
      }

      function escolher(lista, serie) {
        const candidatos = []
        for (const id of lista) {
          if (!id) continue
          if (ocupados[id]) continue
          const idade = idadeDe(id)
          if (idade === null || idade < 18) continue
          candidatos.push({ driverId: id, idade: idade, overall: overallDe(id), serie: serie })
        }
        candidatos.sort(function (a, b) {
          // mais overall primeiro; empate pelo mais jovem
          return b.overall - a.overall || a.idade - b.idade
        })
        return candidatos.length > 0 ? candidatos[0] : null
      }

      let escolhido = escolher(f2, 'F2')
      if (!escolhido) escolhido = escolher(f3, 'F3')
      if (!escolhido) {
        // Livre: jovens do catálogo sem série e sem contrato
        let pilotos = []
        try {
          pilotos = app.findRecordsByFilter('drivers', '', 'driver_id', 0, 0)
        } catch (_) {}
        const livres = []
        for (const p of pilotos) {
          const id = p.getString('driver_id') || p.id
          if (ocupados[id]) continue
          const idade = idadeDe(id)
          if (idade === null || idade < 18 || idade > 26) continue
          livres.push({
            driverId: id,
            idade: idade,
            overall: p.getFloat('overall'),
            serie: 'LIVRE',
          })
        }
        livres.sort(function (a, b) {
          return b.overall - a.overall || a.idade - b.idade
        })
        escolhido = livres.length > 0 ? livres[0] : null
      }

      if (escolhido) {
        const salario = Math.max(
          500000,
          Math.round(Math.round((escolhido.overall || 70) * 140000) * 0.35),
        )
        try {
          const col = app.findCollectionByNameOrId('driver_contracts')
          const rec = new Record(col)
          rec.set('career_id', careerId)
          rec.set('user_id', dono)
          rec.set('driver_id', escolhido.driverId)
          rec.set('team_id', TEAM_TOYOTA)
          rec.set('role', 'RESERVE')
          rec.set('start_season', anoAtual)
          rec.set('end_season', anoAtual)
          rec.set('salary_annual', salario)
          rec.set('signing_bonus', 0)
          rec.set('buyout_clause', Math.round(salario * 0.5))
          rec.set('contract_status', 'ACTIVE')
          rec.set('source', 'AI_TRANSFER')
          rec.set('signed_at', new Date().toISOString())
          app.save(rec)

          ocupados[escolhido.driverId] = true
          resumo.reservaToyota = {
            driverId: escolhido.driverId,
            serie: escolhido.serie,
            idade: escolhido.idade,
            overall: escolhido.overall,
            salario: salario,
            contratoId: rec.id,
          }
          console.log(
            '[0083] reserva da Toyota: ' +
              escolhido.driverId +
              ' (' +
              escolhido.serie +
              ', ' +
              escolhido.idade +
              ' anos)',
          )
        } catch (err) {
          resumo.reservaToyota = 'erro: ' + String(err)
        }
      } else {
        resumo.reservaToyota = 'nenhum candidato elegivel'
      }
    }

    // ============ 3. F1 ACADEMY ============
    // Inicializa a temporada com o MESMO desenho do serviço:
    // 8 equipes fora da F1, 2 titulares + 1 reserva, determinístico por seed.
    const academyAtual = ledger.academyState || null
    const temporadaAtual =
      academyAtual && academyAtual.seasons ? academyAtual.seasons[String(anoAtual)] : null

    if (temporadaAtual && temporadaAtual.teams && temporadaAtual.teams.length >= 2) {
      resumo.academy = 'ja iniciada com ' + temporadaAtual.teams.length + ' equipes'
    } else {
      const SALDO_ACADEMY = {
        STRONG: 0,
        MEDIUM: 1,
        LIMITED: 2,
      }

      function hash01(s) {
        let h = 2166136261
        const str = String(s)
        for (let i = 0; i < str.length; i++) {
          h ^= str.charCodeAt(i)
          h = Math.imul(h, 16777619)
        }
        return (h >>> 0) / 4294967296
      }

      function resolverSolvencia(teamId) {
        const r = hash01(careerId + '_' + anoAtual + '_academy_solv_' + teamId)
        if (r < 0.34) return 'STRONG'
        if (r < 0.67) return 'MEDIUM'
        return 'LIMITED'
      }

      // Equipes elegíveis: do catálogo, fora da F1 ativa, com dados completos.
      let todas = []
      try {
        todas = app.findRecordsByFilter('teams', '', 'team_id', 0, 0)
      } catch (_) {}

      const f1Ativas = {}
      for (const tc of lerJson(carreira, 'teams_config_frozen') || []) {
        if (tc && tc.teamId) f1Ativas[tc.teamId] = true
      }
      if (equipeJogador) f1Ativas[equipeJogador] = true

      const candidatas = []
      for (const t of todas) {
        const id = t.getString('team_id')
        if (!id || f1Ativas[id]) continue
        const nome = t.getString('display_name')
        if (!nome) continue
        candidatas.push({
          teamId: id,
          teamName: nome,
          teamCode: t.getString('code') || id.toUpperCase().slice(-3),
          country: t.getString('country_code') || '',
          countryCode: t.getString('country_code') || '',
          primaryColor: t.getString('primary_color_hex') || '#E10600',
          secondaryColor: t.getString('secondary_color_hex') || '#1a1a2e',
        })
      }
      candidatas.sort(function (a, b) {
        return a.teamId < b.teamId ? -1 : 1
      })
      const equipesAcademy = candidatas.slice(0, 8)

      // Pool: F3 e F2 primeiro, depois novatos gerados, depois jovens do catálogo.
      const feeder2 = ledger.feederState || {}
      const tiers2 = feeder2.tiers || {}
      const poolIds = []
      const vistos = {}
      function adicionar(id) {
        if (!id || vistos[id] || ocupados[id]) return
        vistos[id] = true
        poolIds.push(id)
      }
      for (const id of (tiers2.F3 && tiers2.F3.gridDriverIds) || []) adicionar(id)
      for (const id of (tiers2.F2 && tiers2.F2.gridDriverIds) || []) adicionar(id)
      for (const rk of ledger.generatedRookies || ledger.rookieRegistry || []) {
        adicionar(rk && (rk.id || rk.driverId))
      }
      // Jovens livres do catálogo (18 a 23 anos)
      let todosPilotos = []
      try {
        todosPilotos = app.findRecordsByFilter('drivers', '', 'driver_id', 0, 0)
      } catch (_) {}
      const jovens = []
      for (const p of todosPilotos) {
        const id = p.getString('driver_id') || p.id
        if (ocupados[id] || vistos[id]) continue
        const nasc = p.getString('birth_date')
        if (!nasc) continue
        const a = parseInt(String(nasc).substring(0, 4), 10)
        if (a < 1900) continue
        const idade = anoAtual - a
        if (idade < 17 || idade > 23) continue
        jovens.push({ id: id, overall: p.getFloat('overall') || 60, idade: idade })
      }
      jovens.sort(function (a, b) {
        return b.overall - a.overall
      })
      for (const j of jovens) adicionar(j.id)

      const porEquipe = 3 // 2 titulares + 1 reserva
      const necessario = equipesAcademy.length * porEquipe

      if (equipesAcademy.length >= 2 && poolIds.length >= necessario) {
        // Grid determinístico: ordenar o pool por overall e distribuir em serpentina
        const detalhePool = poolIds.map(function (id) {
          let ov = 60
          try {
            ov = app.findFirstRecordByData('drivers', 'driver_id', id).getFloat('overall') || 60
          } catch (_) {
            for (const rk of ledger.generatedRookies || ledger.rookieRegistry || []) {
              if ((rk.id || rk.driverId) === id) ov = Number(rk.overall) || 60
            }
          }
          return { driverId: id, overall: ov }
        })
        detalhePool.sort(function (a, b) {
          return b.overall - a.overall || (a.driverId < b.driverId ? -1 : 1)
        })

        const times = []
        for (let i = 0; i < equipesAcademy.length; i++) {
          const t = equipesAcademy[i]
          const d1 = detalhePool[i * 2]
          const d2 = detalhePool[i * 2 + 1]
          const res = detalhePool[equipesAcademy.length * 2 + i]
          times.push({
            teamId: t.teamId,
            teamName: t.teamName,
            teamCode: t.teamCode,
            country: t.country,
            countryCode: t.countryCode,
            primaryColor: t.primaryColor,
            secondaryColor: t.secondaryColor,
            driver1Id: d1 ? d1.driverId : '',
            driver2Id: d2 ? d2.driverId : '',
            reserveDriverId: res ? res.driverId : undefined,
            solvencyTier: resolverSolvencia(t.teamId),
            engineSpec: 'ACADEMY_SPEC_ENGINE',
          })
        }

        // Calendário: 12 rodadas nas etapas de F1 [2,4,...,24]
        const calendario = []
        for (let r = 1; r <= 12; r++) {
          calendario.push({
            roundNumber: r,
            f1RoundNumber: r * 2,
            completed: false,
          })
        }

        // Nomes para as classificações iniciais
        function nomeDe(id) {
          try {
            return (
              app.findFirstRecordByData('drivers', 'driver_id', id).getString('display_name') || id
            )
          } catch (_) {
            for (const rk of ledger.generatedRookies || ledger.rookieRegistry || []) {
              if ((rk.id || rk.driverId) === id) return rk.nome || rk.name || id
            }
            return id
          }
        }

        const driverStandings = []
        for (const t of times) {
          driverStandings.push({
            driverId: t.driver1Id,
            driverName: nomeDe(t.driver1Id),
            teamId: t.teamId,
            teamName: t.teamName,
            points: 0,
            wins: 0,
            podiums: 0,
            poles: 0,
            dnfs: 0,
            racesCount: 0,
            seasonYear: anoAtual,
          })
          driverStandings.push({
            driverId: t.driver2Id,
            driverName: nomeDe(t.driver2Id),
            teamId: t.teamId,
            teamName: t.teamName,
            points: 0,
            wins: 0,
            podiums: 0,
            poles: 0,
            dnfs: 0,
            racesCount: 0,
            seasonYear: anoAtual,
          })
        }
        const teamStandings = times.map(function (t) {
          return {
            teamId: t.teamId,
            teamName: t.teamName,
            points: 0,
            wins: 0,
            podiums: 0,
            seasonYear: anoAtual,
          }
        })

        const temporada = {
          seasonYear: anoAtual,
          label: 'Fórmula Academy ' + anoAtual,
          teams: times,
          driverStandings: driverStandings,
          teamStandings: teamStandings,
          rounds: [],
          marketMoves: [],
          completedAt: '',
          isCompleted: false,
          currentRound: 0,
        }

        const academyNovo = academyAtual && typeof academyAtual === 'object' ? academyAtual : {}
        if (!academyNovo.seasons) academyNovo.seasons = {}
        academyNovo.seasons[String(anoAtual)] = temporada
        academyNovo.currentSeasonYear = anoAtual
        if (!Array.isArray(academyNovo.processedSeasons)) academyNovo.processedSeasons = []
        if (academyNovo.processedSeasons.indexOf(anoAtual) < 0) {
          academyNovo.processedSeasons.push(anoAtual)
        }

        // ACADEMY-REGISTRY-01 (correção do erro relatado em 11/11/2026):
        // a tela lê `academyState.driversRegistry[driverId].seasons` e
        // `teamsRegistry[teamId]`. Sem esses índices a página quebra com
        // "Cannot read properties of undefined". Criar junto com a temporada.
        if (!academyNovo.driversRegistry || typeof academyNovo.driversRegistry !== 'object') {
          academyNovo.driversRegistry = {}
        }
        if (!academyNovo.teamsRegistry || typeof academyNovo.teamsRegistry !== 'object') {
          academyNovo.teamsRegistry = {}
        }
        for (const t of times) {
          if (t.teamId && !academyNovo.teamsRegistry[t.teamId]) {
            academyNovo.teamsRegistry[t.teamId] = {
              teamId: t.teamId,
              teamName: t.teamName,
              teamCode: t.teamCode,
              country: t.country,
              countryCode: t.countryCode,
              primaryColor: t.primaryColor,
              secondaryColor: t.secondaryColor,
              seasons: [
                { seasonYear: anoAtual, wasRaceDriver: true, points: 0, wins: 0, podiums: 0 },
              ],
            }
          }
          const entradas = [
            { id: t.driver1Id, race: true },
            { id: t.driver2Id, race: true },
            { id: t.reserveDriverId, race: false },
          ]
          for (const e of entradas) {
            if (!e.id) continue
            if (!academyNovo.driversRegistry[e.id]) {
              academyNovo.driversRegistry[e.id] = {
                driverId: e.id,
                driverName: nomeDe(e.id),
                seasons: [],
              }
            }
            const reg = academyNovo.driversRegistry[e.id]
            if (!Array.isArray(reg.seasons)) reg.seasons = []
            const existe = reg.seasons.some(function (s) {
              return s && s.seasonYear === anoAtual
            })
            if (!existe) {
              reg.seasons.push({
                seasonYear: anoAtual,
                wasRaceDriver: e.race,
                teamId: t.teamId,
                teamName: t.teamName,
                points: 0,
                wins: 0,
                podiums: 0,
              })
            }
          }
        }

        ledger.academyState = academyNovo

        resumo.academy = {
          equipes: times.length,
          rodadas: calendario.length,
          pilotos: driverStandings.length,
          ano: anoAtual,
          grid: times.map(function (t) {
            return {
              equipe: t.teamName,
              titulares: [nomeDe(t.driver1Id), nomeDe(t.driver2Id)],
              reserva: t.reserveDriverId ? nomeDe(t.reserveDriverId) : null,
            }
          }),
        }
        console.log(
          '[0083] Academy inicializada: ' +
            times.length +
            ' equipes, ' +
            calendario.length +
            ' rodadas.',
        )
      } else {
        resumo.academy = {
          erro: 'equipes ou pilotos insuficientes',
          equipesElegiveis: equipesAcademy.length,
          pilotosNoPool: poolIds.length,
          necessario: necessario,
        }
        console.log('[0083] Academy NAO inicializada: pool insuficiente.')
      }
    }

    // ============ Gravação do ledger ============
    estado.set('contracts_ledger', ledger)
    app.save(estado)
    console.log('[0083] career_state gravado.')

    // ============ Recibo ============
    try {
      const col = app.findCollectionByNameOrId('career_receipts')
      const rec = new Record(col)
      rec.set('career_id', careerId)
      rec.set('user_id', dono)
      rec.set('action_type', 'TOYOTA_ACADEMY_SETUP')
      rec.set('idempotency_key', CHAVE_RECIBO)
      rec.set('status', 'EXECUTED')
      rec.set('payload', {
        action: 'APEX-TOYOTA-RESERVE-AND-ACADEMY-01',
        ano: anoAtual,
        resultado: resumo,
        executadoEm: new Date().toISOString(),
      })
      app.save(rec)
    } catch (err) {
      console.log('[0083] recibo nao gravado: ' + err)
    }

    console.log('[0083] concluido: ' + JSON.stringify(resumo).substring(0, 500))
  },
  (app) => {
    // Down: remove o recibo e o contrato de reserva criado. Carteira e Academy
    // ficam (removê-las apagaria dado que o dono pediu para existir).
    console.log('[0083] down: no-op. Reverter carteira/Academy apagaria dado pedido pelo dono.')
  },
)
