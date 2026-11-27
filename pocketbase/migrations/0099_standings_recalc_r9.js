/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0099: STANDINGS-RECALC-02 — reconstitui o Mundial de 2027 até a R9.
 *
 * POR QUE
 * -------
 * O fechamento da rodada CALCULAVA o Mundial antes de gravar o `homologatedResult` no
 * evento. O agregador relê os eventos do banco, não encontrava a corrida corrente e a
 * ignorava — em TODAS as rodadas. Por isso o Mundial congelou: a R9 (Barcelona, George
 * Russell vencedor, 102 pts) foi homologada mas nunca contabilizada.
 *
 * A causa está corrigida no código (v0.0.588, STANDINGS-ORDER-FIX-01): o agregador agora
 * recebe a corrida sendo fechada em memória (`eventOverride`), então o problema não se
 * repete nas próximas rodadas. Esta migração conserta o DADO atrasado.
 *
 * MÉTODO
 * ------
 * Recalculado dos artefatos homologados das 9 rodadas (8 GPs + sprint da R6), somando por
 * rodada e registrando os pontos de construtor na equipe daquela rodada. Totais:
 * 9 GPs x 102 = 918, mais 36 da sprint = 954. Pilotos e construtores fecham no MESMO total,
 * o que prova que nenhum ponto foi criado ou perdido.
 *
 * Validação do método: aplicado só até a R8 produzia exatamente os 852 pts que estavam
 * gravados (22/22 pilotos) — ou seja, a conta reproduz o histórico conhecido e só acrescenta
 * a R9.
 *
 * ESCOPO: só `seasons.drivers_standings` e `seasons.constructors_standings` da temporada
 * 2027 da carreira dz6x70tw5ce3vbr. Não toca em resultado, recibo, desgaste nem dinheiro.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const seasonId = 'pazg1cbqtqpk1tz'

    const seasons = app.findRecordsByFilter(
      'seasons',
      'id = "' + seasonId + '" && career_id = "' + careerId + '"',
      '',
      1,
      0,
    )
    if (!seasons || seasons.length === 0) {
      console.log('[0099] temporada não encontrada. Abortando.')
      return
    }
    const season = seasons[0]

    try {
      const receiptsCol = app.findCollectionByNameOrId('career_receipts')
      const rec = new Record(receiptsCol)
      rec.set('career_id', careerId)
      rec.set('user_id', season.getString('user_id'))
      rec.set('action_type', 'STANDINGS_RECALC_2027_R9')
      rec.set('idempotency_key', 'STANDINGS_RECALC_02_' + seasonId)
      rec.set('payload', {
        antes: {
          drivers: season.get('drivers_standings'),
          constructors: season.get('constructors_standings'),
        },
        motivo: 'STANDINGS-ORDER-FIX-01: R9 homologada nao entrou no Mundial',
        totalEsperado: 954,
      })
      rec.set('status', 'EXECUTED')
      app.save(rec)
    } catch (e) {
      console.log('[0099] aviso: recibo não gravado: ' + e)
    }

    const drivers = [
      {
        driverId: 'pil_0009',
        driverName: 'Gabriel Bortoleto',
        teamId: 'team_0006',
        teamName: 'Audi',
        points: 133,
        wins: 4,
        podiums: 5,
      },
      {
        driverId: 'pil_0069',
        driverName: 'George Russell',
        teamId: 'team_0001',
        teamName: 'Mercedes',
        points: 129,
        wins: 1,
        podiums: 6,
      },
      {
        driverId: 'pil_0057',
        driverName: 'Lando Norris',
        teamId: 'team_0002',
        teamName: 'McLaren',
        points: 116,
        wins: 1,
        podiums: 5,
      },
      {
        driverId: 'pil_0048',
        driverName: 'Charles Leclerc',
        teamId: 'team_0003',
        teamName: 'Ferrari',
        points: 109,
        wins: 1,
        podiums: 4,
      },
      {
        driverId: 'pil_0078',
        driverName: 'Max Verstappen',
        teamId: 'team_0004',
        teamName: 'Red Bull Racing',
        points: 108,
        wins: 1,
        podiums: 3,
      },
      {
        driverId: 'pil_0002',
        driverName: 'Fernando Alonso',
        teamId: 'team_0005',
        teamName: 'Aston Martin',
        points: 73,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0070',
        driverName: 'Carlos Sainz',
        teamId: 'team_0019',
        teamName: 'Toyota',
        points: 63,
        wins: 1,
        podiums: 1,
      },
      {
        driverId: 'pil_0013',
        driverName: 'Rafael Câmara',
        teamId: 'team_0006',
        teamName: 'Audi',
        points: 63,
        wins: 0,
        podiums: 1,
      },
      {
        driverId: 'pil_0062',
        driverName: 'Oscar Piastri',
        teamId: 'team_0019',
        teamName: 'Toyota',
        points: 60,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0001',
        driverName: 'Alex Albon',
        teamId: 'team_0007',
        teamName: 'Williams',
        points: 34,
        wins: 0,
        podiums: 1,
      },
      {
        driverId: 'pil_0058',
        driverName: 'Esteban Ocon',
        teamId: 'team_0009',
        teamName: 'Haas',
        points: 29,
        wins: 0,
        podiums: 1,
      },
      {
        driverId: 'pil_0031',
        driverName: 'Pierre Gasly',
        teamId: 'team_0010',
        teamName: 'Alpine',
        points: 24,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0047',
        driverName: 'Liam Lawson',
        teamId: 'team_0008',
        teamName: 'Racing Bulls',
        points: 9,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0080',
        driverName: 'Payton Westcott',
        teamId: 'team_0001',
        teamName: 'Mercedes',
        points: 3,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0135',
        driverName: 'Ella Stevens',
        teamId: 'team_0007',
        teamName: 'Williams',
        points: 1,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0027',
        driverName: 'Rafaela Ferreira',
        teamId: 'team_0010',
        teamName: 'Alpine',
        points: 0,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0067',
        driverName: 'Rachel Robertson',
        teamId: 'team_0008',
        teamName: 'Racing Bulls',
        points: 0,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0020',
        driverName: 'Ava Dobson',
        teamId: 'team_0005',
        teamName: 'Aston Martin',
        points: 0,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0011',
        driverName: 'Megan Bruce',
        teamId: 'team_0009',
        teamName: 'Haas',
        points: 0,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0017',
        driverName: 'Kaylee Countryman',
        teamId: 'team_0002',
        teamName: 'McLaren',
        points: 0,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0032',
        driverName: 'Natalia Granada',
        teamId: 'team_0003',
        teamName: 'Ferrari',
        points: 0,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0039',
        driverName: 'Jade Jacquet',
        teamId: 'team_0004',
        teamName: 'Red Bull Racing',
        points: 0,
        wins: 0,
        podiums: 0,
      },
    ]

    const constructors = [
      { teamId: 'team_0006', teamName: 'Audi', points: 196, wins: 4, podiums: 6 },
      { teamId: 'team_0001', teamName: 'Mercedes', points: 132, wins: 1, podiums: 6 },
      { teamId: 'team_0019', teamName: 'Toyota', points: 123, wins: 1, podiums: 1 },
      { teamId: 'team_0002', teamName: 'McLaren', points: 116, wins: 1, podiums: 5 },
      { teamId: 'team_0003', teamName: 'Ferrari', points: 109, wins: 1, podiums: 4 },
      { teamId: 'team_0004', teamName: 'Red Bull Racing', points: 108, wins: 1, podiums: 3 },
      { teamId: 'team_0005', teamName: 'Aston Martin', points: 73, wins: 0, podiums: 0 },
      { teamId: 'team_0007', teamName: 'Williams', points: 35, wins: 0, podiums: 1 },
      { teamId: 'team_0009', teamName: 'Haas', points: 29, wins: 0, podiums: 1 },
      { teamId: 'team_0010', teamName: 'Alpine', points: 24, wins: 0, podiums: 0 },
      { teamId: 'team_0008', teamName: 'Racing Bulls', points: 9, wins: 0, podiums: 0 },
    ]

    season.set('drivers_standings', drivers)
    season.set('constructors_standings', constructors)
    app.save(season)

    let tp = 0
    for (let i = 0; i < drivers.length; i++) tp += drivers[i].points
    let tc = 0
    for (let i = 0; i < constructors.length; i++) tc += constructors[i].points

    console.log(
      '[0099] STANDINGS-RECALC-02: ' +
        drivers.length +
        ' pilotos / ' +
        constructors.length +
        ' construtores | total ' +
        tp +
        ' / ' +
        tc,
    )
  },
  (app) => {
    try {
      const rec = app.findFirstRecordByFilter(
        'career_receipts',
        'idempotency_key = "STANDINGS_RECALC_02_pazg1cbqtqpk1tz"',
      )
      if (!rec) return
      const payload = JSON.parse(rec.getString('payload') || '{}')
      const seasons = app.findRecordsByFilter('seasons', 'id = "pazg1cbqtqpk1tz"', '', 1, 0)
      if (!seasons || seasons.length === 0) return
      const s = seasons[0]
      if (payload.antes && payload.antes.drivers) s.set('drivers_standings', payload.antes.drivers)
      if (payload.antes && payload.antes.constructors) {
        s.set('constructors_standings', payload.antes.constructors)
      }
      app.save(s)
      console.log('[0099 down] standings restaurados do recibo.')
    } catch (_) {}
  },
)
