// pocketbase/migrations/0054_apex_query_indexes.js
// APEX-PERF-10: índices compostos para as consultas do salvamento de corrida.
//
// Contexto medido nos logs de produção (07/11/2026):
//   PATCH user_play_sessions/{id}  -> 11,6s  (busca por CHAVE PRIMÁRIA)
//   GET   user_play_sessions/{id}  -> 10,2s  (busca por CHAVE PRIMÁRIA)
//   POST  auth-with-password       -> 66,7s  (bcrypt, não é query)
//
// IMPORTANTE — conclusão do diagnóstico: consulta por id NÃO usa índice
// secundário. Os tempos acima vêm do hook/VM do PocketBase, não do SQLite.
// Índice não resolve aqueles casos.
//
// O que ESTA migração resolve: as consultas por filtro que o salvamento faz em
// laço (receipts por carreira/ação, seasons, componentes). São compostos que
// faltavam e evitam varredura em tabela que cresce a cada corrida.

migrate(
  (app) => {
    const alvos = [
      // recebimentos de idempotência: buscar por carreira + tipo de ação + status
      {
        col: 'career_receipts',
        idx: [
          'CREATE INDEX IF NOT EXISTS idx_receipts_career_action ON career_receipts (career_id, action_type)',
          'CREATE INDEX IF NOT EXISTS idx_receipts_career_status ON career_receipts (career_id, status)',
        ],
      },
      // temporadas e eventos: sempre filtrados por carreira
      {
        col: 'seasons',
        idx: ['CREATE INDEX IF NOT EXISTS idx_seasons_career_year ON seasons (career_id, year)'],
      },
      {
        col: 'season_events',
        idx: ['CREATE INDEX IF NOT EXISTS idx_season_events_season ON season_events (season_id)'],
      },
      // componentes do carro: instalados por equipe aparecem em todo save
      {
        col: 'car_components',
        idx: [
          'CREATE INDEX IF NOT EXISTS idx_car_components_team_installed ON car_components (team_id, is_installed)',
        ],
      },
    ]

    for (const alvo of alvos) {
      let col
      try {
        col = app.findCollectionByNameOrId(alvo.col)
      } catch (_) {
        console.log('[0054] coleção ausente, pulando: ' + alvo.col)
        continue
      }
      const existentes = col.indexes || []
      let alterou = false
      for (const sql of alvo.idx) {
        const nome = (sql.match(/idx_[a-z0-9_]+/i) || [''])[0]
        if (nome && existentes.some((e) => e.includes(nome))) continue
        col.indexes = [...(col.indexes || []), sql]
        alterou = true
      }
      if (alterou) {
        app.save(col)
        console.log('[0054] índices aplicados em ' + alvo.col)
      }
    }
    console.log('[0054] concluído.')
  },
  (app) => {
    // down: remove apenas os índices criados aqui
    const nomes = [
      'idx_receipts_career_action',
      'idx_receipts_career_status',
      'idx_seasons_career_year',
      'idx_season_events_season',
      'idx_car_components_team_installed',
    ]
    for (const colName of ['career_receipts', 'seasons', 'season_events', 'car_components']) {
      try {
        const col = app.findCollectionByNameOrId(colName)
        col.indexes = (col.indexes || []).filter((e) => !nomes.some((n) => e.includes(n)))
        app.save(col)
      } catch (_) {}
    }
  },
)
