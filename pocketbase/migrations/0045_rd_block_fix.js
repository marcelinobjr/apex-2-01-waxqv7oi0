// pocketbase/migrations/0045_rd_block_fix.js
// APEX GP MANAGER 2.0 — RD-BLOCK-FIX-01 (v0.0.332)
// 1. Remove required constraint from rounds_remaining on rd_projects and facility_projects
//    (PocketBase considers 0 as blank when required: true on number fields, causing 400).
// 2. Idempotent repair for career dz6x70tw5ce3vbr:
//    - Completes round 4 (event 2icca4o1x57qcu2 -> COMPLETED).
//    - Resolves research for project ome0wwrgdqsxmul ("Asas") deterministically via project_seed.
//    - Advances season qpfaa4pirlsrvrc to current_round = 5.
//    - Records RACE_COMPLETED receipt with canonical idempotency_key.

migrate(
  (app) => {
    // ============================================================
    // 1. BLINDAGEM DE SCHEMA: rounds_remaining aceita 0 sem 400
    // ============================================================
    try {
      const rdCol = app.findCollectionByNameOrId('rd_projects')
      const rrField = rdCol.fields.getByName('rounds_remaining')
      if (rrField) {
        rrField.required = false
      }
      app.save(rdCol)
    } catch (err) {
      console.warn(
        '[0045_rd_block_fix] Erro ao ajustar campo rounds_remaining em rd_projects:',
        err,
      )
    }

    try {
      const facCol = app.findCollectionByNameOrId('facility_projects')
      const facRr = facCol.fields.getByName('rounds_remaining')
      if (facRr) {
        facRr.required = false
      }
      app.save(facCol)
    } catch (_) {}

    // ============================================================
    // 2. REPARO IDEMPOTENTE DA CARREIRA dz6x70tw5ce3vbr (Etapa A)
    // ============================================================
    const careerId = 'dz6x70tw5ce3vbr'
    const seasonId = 'qpfaa4pirlsrvrc'
    const eventId = '2icca4o1x57qcu2'
    const projectId = 'ome0wwrgdqsxmul'
    const raceReceiptKey = 'RACE_OFFICIAL_' + careerId + '_' + seasonId + '_R4'

    // Verificar se a carreira existe nesta base
    let career
    try {
      career = app.findRecordById('careers', careerId)
    } catch (_) {
      career = null
    }

    if (!career) {
      // Base vazia ou outro ambiente — migração idempotente não falha
      return
    }

    const userId = career.getString('user_id') || '9benxw065hucpqj'

    // Verificar se o recibo canônico da rodada 4 já existe
    const existingRaceReceipts = app.findRecordsByFilter(
      'career_receipts',
      'idempotency_key = {:key}',
      '',
      1,
      0,
      { key: raceReceiptKey },
    )

    if (existingRaceReceipts.length > 0) {
      console.log(
        '[0045_rd_block_fix] Carreira já possui recibo RACE_COMPLETED R4. Pulando etapa A.',
      )
      return
    }

    // A.1: Executar sorte técnico único determinístico do projeto "Asas"
    try {
      const project = app.findRecordById('rd_projects', projectId)
      if (project && project.getString('status_canonical') === 'RESEARCHING') {
        const OUTCOME_TABLE = {
          CONSERVADORA: {
            excellent: 0.2,
            normal: 0.75,
            multExcellent: 1.0,
            multNormal: 0.7,
            multPoor: 0.3,
            failChance: 0.0,
          },
          EQUILIBRADA: {
            excellent: 0.25,
            normal: 0.7,
            multExcellent: 1.0,
            multNormal: 1.0,
            multPoor: 0.5,
            failChance: 0.05,
          },
          AGRESSIVA: {
            excellent: 0.35,
            normal: 0.45,
            multExcellent: 1.3,
            multNormal: 1.0,
            multPoor: 0.5,
            failChance: 0.15,
          },
        }

        function hash32(str) {
          let h = 2166136261
          for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i)
            h = Math.imul(h, 16777619)
          }
          return h >>> 0
        }

        function makeRng(seedStr) {
          let s = hash32(seedStr) || 123456789
          return function () {
            s ^= s << 13
            s >>>= 0
            s ^= s >> 17
            s >>>= 0
            s ^= s << 5
            s >>>= 0
            return s / 4294967296
          }
        }

        const projectSeed = project.getString('project_seed') || 'RDSEED_B0E49A97'
        const resultSeed = projectSeed + '_RESULT'
        const strategy = project.getString('risk_strategy') || 'EQUILIBRADA'
        const table = OUTCOME_TABLE[strategy] || OUTCOME_TABLE.EQUILIBRADA
        const rng = makeRng(resultSeed)

        // Obter estado e instalações para score de qualidade
        const states = app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
          cid: careerId,
        })
        let fac = {}
        let stateRec = null
        if (states.length > 0) {
          stateRec = states[0]
          try {
            fac = JSON.parse(stateRec.getString('facilities_state') || '{}') || {}
          } catch (_) {
            fac = {}
          }
        }

        const facScore = (Number(fac.cfd_cluster || 1) / 5 + Number(fac.wind_tunnel || 1) / 5) / 2
        const cost = project.getInt('cost') || 10000000
        const investmentScore = Math.min(1, cost / 20000000)

        const failRoll = rng()
        const failChance = Math.min(0.5, table.failChance + Math.max(0, 0.1 - facScore * 0.1))
        const roll = rng()
        let outcome
        if (failRoll < failChance) {
          outcome = 'FAILED'
        } else if (roll < table.excellent) {
          outcome = 'EXCELLENT'
        } else if (roll < table.excellent + table.normal) {
          outcome = 'NORMAL'
        } else {
          outcome = 'POOR'
        }

        let mult = table.multNormal
        if (outcome === 'EXCELLENT') mult = table.multExcellent
        if (outcome === 'POOR') mult = table.multPoor
        const base = { EXCELLENT: 15, NORMAL: 8, POOR: 2 }[outcome] || 0
        const gainPct =
          Math.round(base * mult * (0.7 + 0.3 * facScore) * (0.8 + 0.4 * investmentScore) * 10) / 10

        // Atualizar financeiro no career_state (commit da reserva)
        if (stateRec) {
          const cash = stateRec.getInt('cash_balance') || 0
          const capSpent = stateRec.getInt('cost_cap_spent') || 0
          const resCash = stateRec.getInt('reserved_cash') || 0
          const resCap = stateRec.getInt('reserved_cost_cap') || 0

          stateRec.set('cash_balance', Math.max(0, cash - cost))
          stateRec.set('cost_cap_spent', capSpent + cost)
          stateRec.set('reserved_cash', Math.max(0, resCash - cost))
          stateRec.set('reserved_cost_cap', Math.max(0, resCap - cost))
          app.save(stateRec)

          // Recibo de commit da reserva
          const commitReceiptCol = app.findCollectionByNameOrId('career_receipts')
          const commitReceipt = new Record(commitReceiptCol)
          commitReceipt.set('career_id', careerId)
          commitReceipt.set('user_id', userId)
          commitReceipt.set('action_type', 'FINANCE_COMMIT')
          commitReceipt.set('idempotency_key', 'RD_RESERVE_' + careerId + '_c311582a_COMMIT')
          commitReceipt.set('status', 'EXECUTED')
          commitReceipt.set('payload', {
            reservationKey: 'RD_RESERVE_' + careerId + '_c311582a',
            costCash: cost,
            costCap: cost,
            released: false,
            extraPayload: { projectId: projectId, phase: 'RESEARCH_DONE' },
            timestamp: new Date().toISOString(),
          })
          app.save(commitReceipt)
        }

        // Atualizar projeto rd_projects
        project.set('rounds_remaining', 0)
        project.set('result_seed', resultSeed)
        project.set('result_rolled_at', new Date().toISOString())
        project.set('result_detail', {
          outcome: outcome,
          gainPct: gainPct,
          facilityScore: facScore,
          investmentScore: investmentScore,
          targets: ['aeroDownforce', 'aeroEfficiency'],
          strategy: strategy,
        })
        project.set('spent_cash', cost)
        project.set('spend_cap_used', cost)
        project.set('progress_pct', 100)
        project.set('status_canonical', outcome === 'FAILED' ? 'FAILED' : 'DESIGNED')
        project.set('status', outcome === 'FAILED' ? 'COMPLETED' : 'IN_PROGRESS')

        let history = []
        try {
          history = JSON.parse(project.getString('state_history') || '[]') || []
        } catch (_) {
          history = []
        }
        history.push({
          state: outcome === 'FAILED' ? 'FAILED' : 'DESIGNED',
          at: new Date().toISOString(),
          note:
            'RD-BLOCK-FIX-01: Resultado técnico materializado (' +
            outcome +
            ', +' +
            gainPct +
            '%).',
        })
        project.set('state_history', history)
        app.save(project)

        console.log(
          '[0045_rd_block_fix] Projeto Asas concluído com sucesso: ' +
            outcome +
            ', +' +
            gainPct +
            '%.',
        )
      }
    } catch (rdErr) {
      console.warn('[0045_rd_block_fix] Aviso ao concluir pesquisa do projeto Asas:', rdErr)
    }

    // A.2: Atualizar evento da rodada 4 para COMPLETED
    try {
      const eventRec = app.findRecordById('season_events', eventId)
      if (eventRec) {
        eventRec.set('status', 'COMPLETED')
        app.save(eventRec)
        console.log('[0045_rd_block_fix] Evento 2icca4o1x57qcu2 marcado como COMPLETED.')
      }
    } catch (evErr) {
      console.warn('[0045_rd_block_fix] Aviso ao atualizar evento 2icca4o1x57qcu2:', evErr)
    }

    // A.3: Avançar temporada para rodada 5
    try {
      const seasonRec = app.findRecordById('seasons', seasonId)
      if (seasonRec) {
        const curRound = seasonRec.getInt('current_round') || 4
        if (curRound <= 4) {
          seasonRec.set('current_round', 5)
          app.save(seasonRec)
          console.log('[0045_rd_block_fix] Temporada qpfaa4pirlsrvrc avançada para round 5.')
        }
      }
    } catch (seasErr) {
      console.warn('[0045_rd_block_fix] Aviso ao atualizar temporada:', seasErr)
    }

    // A.4: Gravar recibo oficial RACE_COMPLETED da rodada 4
    try {
      const receiptCol = app.findCollectionByNameOrId('career_receipts')
      const raceReceipt = new Record(receiptCol)
      raceReceipt.set('career_id', careerId)
      raceReceipt.set('user_id', userId)
      raceReceipt.set('action_type', 'RACE_COMPLETED')
      raceReceipt.set('idempotency_key', raceReceiptKey)
      raceReceipt.set('payload', {
        round: 4,
        isSeasonCompleted: false,
        repairedBy: 'RD-BLOCK-FIX-01',
        timestamp: new Date().toISOString(),
      })
      raceReceipt.set('status', 'EXECUTED')
      app.save(raceReceipt)
      console.log('[0045_rd_block_fix] Recibo canônico RACE_COMPLETED R4 registrado com sucesso.')
    } catch (recErr) {
      console.warn('[0045_rd_block_fix] Aviso ao gravar recibo RACE_COMPLETED R4:', recErr)
    }
  },
  (app) => {
    // Reversão
    try {
      const rdCol = app.findCollectionByNameOrId('rd_projects')
      const rrField = rdCol.fields.getByName('rounds_remaining')
      if (rrField) {
        rrField.required = true
      }
      app.save(rdCol)
    } catch (_) {}
  },
)
