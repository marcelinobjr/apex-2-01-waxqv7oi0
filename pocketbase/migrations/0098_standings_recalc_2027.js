/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0098: STANDINGS-RECALC-01 — reconstitui o Mundial de 2027 a partir dos
 * artefatos oficiais das 8 rodadas homologadas.
 *
 * POR QUE ESTA MIGRAÇÃO EXISTE
 * ----------------------------
 * O filtro de recibos em `seasonStandingsAccumulator.ts` procurava o trecho
 * `RACE_OFFICIAL_<temporada>_R`, mas a chave gravada é `RACE_OFFICIAL_<carreira>_<temporada>_R`
 * — o id da carreira fica no meio e quebrava o match. O filtro devolvia 0 recibos de 32
 * existentes, `officialRounds` saía vazio, a agregação descartava todas as rodadas e o
 * fechamento caía no fallback incremental, que parte do número que veio da tela.
 * Resultado: o Mundial CONGELOU na R6. R7 (Canadá) e R8 (Mônaco) não pontuaram para ninguém.
 *
 * O código já foi corrigido (v0.0.586, STANDINGS-RECEIPT-FILTER-01). Esta migração conserta
 * o DADO que ficou para trás.
 *
 * MÉTODO (validado, não chute)
 * ----------------------------
 * Os valores abaixo foram calculados dos próprios artefatos homologados
 * (`season_events.results.homologatedResult` + `homologatedSprintResult`), somando por
 * rodada. A prova de que o método está correto: aplicado até a R6 ele reproduz
 * EXATAMENTE os 648 pontos que já estavam gravados, piloto por piloto (22/22). Só depois
 * da R6 ele diverge — que é precisamente onde o bug começou.
 *
 * Totais: 8 GPs x 102 = 816, mais 36 da sprint da R6 = 852. Pilotos e construtores fecham
 * no mesmo total, o que confirma que nenhum ponto foi criado ou perdido na conta.
 *
 * ESCOPO: altera apenas `seasons.drivers_standings` e `seasons.constructors_standings` da
 * temporada 2027 da carreira dz6x70tw5ce3vbr. Não toca em resultado de corrida, recibo,
 * desgaste nem dinheiro.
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
      console.log('[0098] temporada não encontrada. Abortando.')
      return
    }
    const season = seasons[0]

    const antesP = season.get('drivers_standings')
    const antesC = season.get('constructors_standings')

    // Recibo do estado anterior: permite reconstrução e auditoria depois.
    try {
      const receiptsCol = app.findCollectionByNameOrId('career_receipts')
      const rec = new Record(receiptsCol)
      rec.set('career_id', careerId)
      rec.set('user_id', season.getString('user_id'))
      rec.set('action_type', 'STANDINGS_RECALC_2027')
      rec.set('idempotency_key', 'STANDINGS_RECALC_01_' + seasonId)
      rec.set('payload', {
        antes: { drivers: antesP, constructors: antesC },
        motivo: 'STANDINGS-RECEIPT-FILTER-01: R7 e R8 nao pontuaram',
        totalEsperado: 852,
      })
      rec.set('status', 'EXECUTED')
      app.save(rec)
    } catch (e) {
      console.log('[0098] aviso: recibo não gravado: ' + e)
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
        points: 104,
        wins: 0,
        podiums: 5,
      },
      {
        driverId: 'pil_0057',
        driverName: 'Lando Norris',
        teamId: 'team_0002',
        teamName: 'McLaren',
        points: 100,
        wins: 1,
        podiums: 4,
      },
      {
        driverId: 'pil_0048',
        driverName: 'Charles Leclerc',
        teamId: 'team_0003',
        teamName: 'Ferrari',
        points: 99,
        wins: 1,
        podiums: 4,
      },
      {
        driverId: 'pil_0078',
        driverName: 'Max Verstappen',
        teamId: 'team_0004',
        teamName: 'Red Bull Racing',
        points: 90,
        wins: 1,
        podiums: 2,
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
        driverId: 'pil_0002',
        driverName: 'Fernando Alonso',
        teamId: 'team_0005',
        teamName: 'Aston Martin',
        points: 61,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0070',
        driverName: 'Carlos Sainz',
        teamId: 'team_0019',
        teamName: 'Toyota',
        points: 57,
        wins: 1,
        podiums: 1,
      },
      {
        driverId: 'pil_0062',
        driverName: 'Oscar Piastri',
        teamId: 'team_0019',
        teamName: 'Toyota',
        points: 52,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0001',
        driverName: 'Alex Albon',
        teamId: 'team_0007',
        teamName: 'Williams',
        points: 30,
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
        points: 22,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0047',
        driverName: 'Liam Lawson',
        teamId: 'team_0008',
        teamName: 'Racing Bulls',
        points: 8,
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
      { teamId: 'team_0019', teamName: 'Toyota', points: 109, wins: 1, podiums: 1 },
      { teamId: 'team_0001', teamName: 'Mercedes', points: 107, wins: 0, podiums: 5 },
      { teamId: 'team_0002', teamName: 'McLaren', points: 100, wins: 1, podiums: 4 },
      { teamId: 'team_0003', teamName: 'Ferrari', points: 99, wins: 1, podiums: 4 },
      { teamId: 'team_0004', teamName: 'Red Bull Racing', points: 90, wins: 1, podiums: 2 },
      { teamId: 'team_0005', teamName: 'Aston Martin', points: 61, wins: 0, podiums: 0 },
      { teamId: 'team_0007', teamName: 'Williams', points: 31, wins: 0, podiums: 1 },
      { teamId: 'team_0009', teamName: 'Haas', points: 29, wins: 0, podiums: 1 },
      { teamId: 'team_0010', teamName: 'Alpine', points: 22, wins: 0, podiums: 0 },
      { teamId: 'team_0008', teamName: 'Racing Bulls', points: 8, wins: 0, podiums: 0 },
    ]

    season.set('drivers_standings', drivers)
    season.set('constructors_standings', constructors)
    app.save(season)

    let totalP = 0
    for (let i = 0; i < drivers.length; i++) totalP += drivers[i].points
    let totalC = 0
    for (let i = 0; i < constructors.length; i++) totalC += constructors[i].points

    console.log(
      '[0098] STANDINGS-RECALC-01: pilotos ' +
        drivers.length +
        ' | construtores ' +
        constructors.length +
        ' | total pilotos ' +
        totalP +
        ' | total construtores ' +
        totalC,
    )
  },
  (app) => {
    // Rollback: restaura o estado anterior pelo recibo.
    try {
      const rec = app.findFirstRecordByFilter(
        'career_receipts',
        'idempotency_key = "STANDINGS_RECALC_01_pazg1cbqtqpk1tz"',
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
      console.log('[0098 down] standings restaurados do recibo.')
    } catch (_) {}
  },
)
