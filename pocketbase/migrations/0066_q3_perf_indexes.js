// pocketbase/migrations/0066_q3_perf_indexes.js
// Q3-PERF-01: índices para as consultas executadas ao concluir o Q3.
//
// Contexto medido nos logs de produção (10/11/2026):
//   GET  car_components (instalados, universo 44 + temporadas antigas) -> 55,7s
//   GET  car_components (outros tipos)                                 -> 36,9s
//   PATCH season_events (weekendProgress Q1+Q2+Q3)                     -> ~5min
//
// Filtros reais usados pelo código em completeQualifyingStage / gestão de PUs da IA:
//   1. career_id = X && is_installed = true
//   2. career_id = X && component_type = "engine" && season_year = Y
//   3. career_id = X && component_type = "engine" && is_installed = true && season_year = Y
//   4. career_id = X && team_id = T && car_index = N && component_type = "engine" && is_installed = true
//   5. season_events: leitura/escrita do evento ativo por (career_id, round) e (career_id, status)
//
// Estratégia: CREATE INDEX IF NOT EXISTS via SQL direto (idempotente), com try/catch
// por instrução para não bloquear o deploy caso alguma coluna legada não exista.
migrate(
  (app) => {
    const statements = [
      // car_components — consultas da gestão de desgaste e de motores
      'CREATE INDEX IF NOT EXISTS idx_car_components_career_installed ON car_components (career_id, is_installed)',
      'CREATE INDEX IF NOT EXISTS idx_car_components_career_type_year ON car_components (career_id, component_type, season_year)',
      'CREATE INDEX IF NOT EXISTS idx_car_components_career_year_type_installed ON car_components (career_id, season_year, component_type, is_installed)',
      'CREATE INDEX IF NOT EXISTS idx_car_components_career_team_car_type ON car_components (career_id, team_id, car_index, component_type)',
      // season_events — leitura/escrita do evento ativo do fim de semana
      'CREATE INDEX IF NOT EXISTS idx_season_events_career_round ON season_events (career_id, round)',
      'CREATE INDEX IF NOT EXISTS idx_season_events_career_status ON season_events (career_id, status)',
    ]

    let aplicados = 0
    for (const sql of statements) {
      try {
        app.db().newQuery(sql).execute()
        aplicados++
      } catch (e) {
        console.log('[0066] índice ignorado (' + sql + '): ' + e)
      }
    }
    console.log('[0066] concluído — ' + aplicados + '/' + statements.length + ' índices aplicados.')
  },
  (app) => {
    const nomes = [
      'idx_car_components_career_installed',
      'idx_car_components_career_type_year',
      'idx_car_components_career_year_type_installed',
      'idx_car_components_career_team_car_type',
      'idx_season_events_career_round',
      'idx_season_events_career_status',
    ]
    for (const nome of nomes) {
      try {
        app
          .db()
          .newQuery('DROP INDEX IF EXISTS ' + nome)
          .execute()
      } catch (_) {}
    }
    console.log('[0066] down concluído.')
  },
)
