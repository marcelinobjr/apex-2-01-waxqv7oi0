/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0100: SPRINT-R2-RECONSTRUCT — devolve à R2 (Xangai) da carreira nova o
 * registro da sprint, que existia nos pontos mas não no evento.
 *
 * O QUE ESTAVA ERRADO (medido)
 * ---------------------------
 * A temporada 2026 da carreira 3d5g9h2esk65u3r tinha 341 pontos no Mundial, mas a soma das
 * três corridas em `pointsDistributed` dava 305. Os 36 pontos de diferença formavam
 * EXATAMENTE 8-7-6-5-4-3-2-1 — a distribuição de uma sprint — e o evento da R2 está
 * marcado `weekend_format = SPRINT`, porém SEM `sprintResult`, SEM `homologatedSprintResult`
 * e SEM recibo de sprint.
 *
 * Causa: o fechamento da rodada substituía `results` inteiro (bug SPRINT-PERSIST-01,
 * corrigido em 12/11/2026 na v0.0.561). Esta carreira foi aberta e disputada ANTES da
 * correção, então a sprint foi creditada no total e apagada do evento.
 *
 * MÉTODO
 * ------
 * A ordem da sprint é reconstruída pelo RESÍDUO: pontos gravados no Mundial menos a soma
 * das corridas homologadas. Os resíduos formaram 8-7-6-5-4-3-2-1 sem sobra — assinatura
 * única da sprint, prova de que a atribuição está correta.
 *
 * LIMITE — o que NÃO é inventado
 * ------------------------------
 * Pontos e pilotos são os reais. Tempos de volta, gaps e ordem de chegada dentro da mesma
 * faixa de pontos NÃO existem no banco e não são fabricados: o artefato fica marcado com
 * `reconstructedFromResidual: true`.
 *
 * ESCOPO: grava `homologatedSprintResult` + `sprintPointsAwarded` na R2 de
 * `fpa7yp04mysvng8` e recibo de auditoria. Não altera pontos do Mundial (já os contêm).
 */

migrate(
  (app) => {
    const careerId = '3d5g9h2esk65u3r'
    const seasonId = 'fpa7yp04mysvng8'

    const evs = app.findRecordsByFilter(
      'season_events',
      'season_id = "' + seasonId + '" && round = 2',
      '',
      1,
      0,
    )
    if (!evs || evs.length === 0) {
      console.log('[0100] evento R2 não encontrado. Abortando.')
      return
    }
    const ev = evs[0]

    if (ev.getString('weekend_format') !== 'SPRINT') {
      console.log('[0100] R2 não é sprint. Abortando.')
      return
    }

    let results = {}
    try {
      results = JSON.parse(ev.getString('results') || '{}')
    } catch (_) {
      results = {}
    }

    if (results.homologatedSprintResult) {
      console.log('[0100] R2 já tem sprint homologada. Nada a fazer.')
      return
    }

    const classificacao = [
      {
        position: 1,
        driverId: 'pil_0009',
        driverName: 'Gabriel Bortoleto',
        teamId: 'team_0005',
        teamName: 'Aston Martin',
        teamCode: '',
        points: 8,
        status: 'FINISHED',
      },
      {
        position: 2,
        driverId: 'pil_0010',
        driverName: 'Valtteri Bottas',
        teamId: 'team_0005',
        teamName: 'Aston Martin',
        teamCode: '',
        points: 7,
        status: 'FINISHED',
      },
      {
        position: 3,
        driverId: 'pil_0013',
        driverName: 'Rafael Câmara',
        teamId: 'team_0007',
        teamName: 'Williams',
        teamCode: '',
        points: 6,
        status: 'FINISHED',
      },
      {
        position: 4,
        driverId: 'pil_0008',
        driverName: 'Ryan Blaney',
        teamId: 'team_0004',
        teamName: 'Red Bull Racing',
        teamCode: '',
        points: 5,
        status: 'FINISHED',
      },
      {
        position: 5,
        driverId: 'pil_0014',
        driverName: 'Nick Cassidy',
        teamId: 'team_0007',
        teamName: 'Williams',
        teamCode: '',
        points: 4,
        status: 'FINISHED',
      },
      {
        position: 6,
        driverId: 'pil_0005',
        driverName: 'Oliver Bearman',
        teamId: 'team_0003',
        teamName: 'Ferrari',
        teamCode: '',
        points: 3,
        status: 'FINISHED',
      },
      {
        position: 7,
        driverId: 'pil_0006',
        driverName: 'Christopher Bell',
        teamId: 'team_0003',
        teamName: 'Ferrari',
        teamCode: '',
        points: 2,
        status: 'FINISHED',
      },
      {
        position: 8,
        driverId: 'pil_0003',
        driverName: 'Kimi Antonelli',
        teamId: 'team_0002',
        teamName: 'McLaren',
        teamCode: '',
        points: 1,
        status: 'FINISHED',
      },
    ]

    const pointsDistributed = {
      pil_0009: 8,
      pil_0010: 7,
      pil_0013: 6,
      pil_0008: 5,
      pil_0014: 4,
      pil_0005: 3,
      pil_0006: 2,
      pil_0003: 1,
    }

    const homologated = {
      status: 'HOMOLOGATED',
      seasonId: seasonId,
      careerId: careerId,
      eventId: ev.id,
      round: 2,
      circuitId: ev.getString('circuit_id') || '',
      sessionType: 'SPRINT',
      classification: classificacao,
      winnerDriverId: 'pil_0009',
      podiumDriverIds: ['pil_0009', 'pil_0010', 'pil_0013'],
      pointsDistributed: pointsDistributed,
      reconstructedFromResidual: true,
      homologatedAt: new Date().toISOString(),
    }

    results.homologatedSprintResult = homologated
    results.sprintPointsAwarded = true
    if (!results.sprintResult) {
      results.sprintResult = {
        results: classificacao,
        pointsDistributed: pointsDistributed,
        reconstructedFromResidual: true,
      }
    }

    ev.set('results', results)
    app.save(ev)

    try {
      const receiptsCol = app.findCollectionByNameOrId('career_receipts')
      const rec = new Record(receiptsCol)
      rec.set('career_id', careerId)
      rec.set('user_id', ev.getString('user_id'))
      rec.set('action_type', 'SPRINT_RECONSTRUCTED_R2')
      rec.set('idempotency_key', 'SPRINT_RECONSTRUCT_R2_' + seasonId)
      rec.set('payload', {
        evento: ev.id,
        total: 36,
        ordem: '8-7-6-5-4-3-2-1 reconstruido por residuo',
        metodo: 'gravado no Mundial menos soma das corridas homologadas',
      })
      rec.set('status', 'EXECUTED')
      app.save(rec)
    } catch (e) {
      console.log('[0100] aviso: recibo não gravado: ' + e)
    }

    console.log('[0100] SPRINT-R2-RECONSTRUCT: sprint gravada na R2 com 8 pilotos e 36 pontos.')
  },
  (app) => {
    try {
      const evs = app.findRecordsByFilter(
        'season_events',
        'season_id = "fpa7yp04mysvng8" && round = 2',
        '',
        1,
        0,
      )
      if (!evs || evs.length === 0) return
      const ev = evs[0]
      const results = JSON.parse(ev.getString('results') || '{}')
      if (
        results.homologatedSprintResult &&
        results.homologatedSprintResult.reconstructedFromResidual
      ) {
        delete results.homologatedSprintResult
        delete results.sprintResult
        delete results.sprintPointsAwarded
        ev.set('results', results)
        app.save(ev)
        console.log('[0100 down] sprint reconstruída removida.')
      }
    } catch (_) {}
  },
)
