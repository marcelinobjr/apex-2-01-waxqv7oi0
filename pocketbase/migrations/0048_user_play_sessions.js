// pocketbase/migrations/0048_user_play_sessions.js
// APEX GP MANAGER 2.0 — ANLY-01: Coleção user_play_sessions
// Entidade canônica para telemetria de sessões ativas de uso por usuário.
// Campos mínimos exigidos:
// id, user_id (relation->users), started_at (date), last_active_at (date), ended_at (date),
// active_seconds (number), access_period (select: MORNING | AFTERNOON | NIGHT | MIXED),
// created (autodate), updated (autodate)
//
// Regras RLS:
// listRule / viewRule: @request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)
// createRule: @request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.body.user_id = @request.auth.id)
// updateRule: @request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)
// deleteRule: @request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin')

migrate(
  (app) => {
    console.log('[0048_user_play_sessions] Iniciando migração 0048...')

    const usersCol = app.findCollectionByNameOrId('users')

    let sessionsCol
    try {
      sessionsCol = app.findCollectionByNameOrId('user_play_sessions')
      console.log('[0048_user_play_sessions] Coleção user_play_sessions já existe.')
    } catch (_) {
      sessionsCol = new Collection({
        name: 'user_play_sessions',
        type: 'base',
        listRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)",
        viewRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)",
        createRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.body.user_id = @request.auth.id)",
        updateRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)",
        deleteRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin')",
        fields: [
          {
            name: 'user_id',
            type: 'relation',
            required: true,
            collectionId: usersCol.id,
            cascadeDelete: true,
            maxSelect: 1,
          },
          {
            name: 'started_at',
            type: 'date',
            required: true,
          },
          {
            name: 'last_active_at',
            type: 'date',
            required: true,
          },
          {
            name: 'ended_at',
            type: 'date',
            required: false,
          },
          {
            name: 'active_seconds',
            type: 'number',
            required: false,
            min: 0,
            onlyInt: true,
          },
          {
            name: 'access_period',
            type: 'select',
            required: false,
            values: ['MORNING', 'AFTERNOON', 'NIGHT', 'MIXED'],
            maxSelect: 1,
          },
          {
            name: 'period_breakdown',
            type: 'json',
            required: false,
          },
          {
            name: 'is_closed',
            type: 'bool',
            required: false,
          },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_user_play_sessions_user ON user_play_sessions (user_id)',
          'CREATE INDEX idx_user_play_sessions_started ON user_play_sessions (started_at DESC)',
          'CREATE INDEX idx_user_play_sessions_last_active ON user_play_sessions (last_active_at DESC)',
          'CREATE INDEX idx_user_play_sessions_user_started ON user_play_sessions (user_id, started_at DESC)',
          'CREATE INDEX idx_user_play_sessions_closed ON user_play_sessions (is_closed)',
        ],
      })

      app.save(sessionsCol)
      console.log('[0048_user_play_sessions] Coleção user_play_sessions criada com sucesso.')
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('user_play_sessions')
      app.delete(col)
      console.log('[0048_user_play_sessions] Coleção user_play_sessions revertida com sucesso.')
    } catch (_) {}
  },
)
