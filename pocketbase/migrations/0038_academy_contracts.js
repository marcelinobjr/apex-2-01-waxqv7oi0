// pocketbase/migrations/0038_academy_contracts.js
/**
 * APEX GP MANAGER 2.0 — ACADEMY-CONTRACT-01
 * Criação da entidade canônica específica para vínculo de Academia:
 * Coleção `academy_contracts`.
 *
 * REQUISITOS (itens 4 e 10 da especificação):
 * - Identificar no mínimo: career_id, team_id, driver_id, start_season, start_round,
 *   end_season ou duration, status, origin/source, initial_cost, periodic_cost.
 * - Status possíveis: ACTIVE, EXPIRED, RELEASED, PROMOTED.
 * - Registros contêm team_id canônico (não managed_team_id) para permitir suporte futuro
 *   a academias de equipes IA sem arquitetura exclusiva da equipe humana.
 * - Índices por carreira, equipe, piloto e status.
 */

migrate(
  (app) => {
    let careersId
    let usersId
    try {
      careersId = app.findCollectionByNameOrId('careers').id
      usersId = '_pb_users_auth_'
    } catch (e) {
      careersId = 'careers'
      usersId = '_pb_users_auth_'
    }

    let academyContractsCol
    try {
      academyContractsCol = app.findCollectionByNameOrId('academy_contracts')
    } catch (_) {
      academyContractsCol = null
    }

    if (!academyContractsCol) {
      academyContractsCol = new Collection({
        name: 'academy_contracts',
        type: 'base',
        listRule: '@request.auth.id != "" && user_id = @request.auth.id',
        viewRule: '@request.auth.id != "" && user_id = @request.auth.id',
        createRule: '@request.auth.id != ""',
        updateRule: '@request.auth.id != "" && user_id = @request.auth.id',
        deleteRule: '@request.auth.id != "" && user_id = @request.auth.id',
        fields: [
          {
            name: 'career_id',
            type: 'relation',
            required: true,
            collectionId: careersId,
            cascadeDelete: true,
            maxSelect: 1,
          },
          {
            name: 'user_id',
            type: 'relation',
            required: true,
            collectionId: usersId,
            cascadeDelete: true,
            maxSelect: 1,
          },
          { name: 'team_id', type: 'text', required: true, maxSize: 50 },
          { name: 'driver_id', type: 'text', required: true, maxSize: 50 },
          { name: 'start_season', type: 'number', required: true, onlyInt: true },
          { name: 'start_round', type: 'number', onlyInt: true },
          { name: 'end_season', type: 'number', onlyInt: true },
          { name: 'duration_seasons', type: 'number', onlyInt: true },
          {
            name: 'status',
            type: 'select',
            required: true,
            values: ['ACTIVE', 'EXPIRED', 'RELEASED', 'PROMOTED'],
            maxSelect: 1,
          },
          { name: 'origin', type: 'text', maxSize: 50 }, // 'RADAR_SIGNING', 'INITIAL_BATCH', 'SCOUTED', 'PROMOTED_FROM_JUNIOR'
          { name: 'initial_cost', type: 'number', onlyInt: false },
          { name: 'periodic_cost', type: 'number', onlyInt: false },
          { name: 'notes', type: 'text', maxSize: 500 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_acad_cnt_career ON academy_contracts (career_id)',
          'CREATE INDEX idx_acad_cnt_team ON academy_contracts (career_id, team_id)',
          'CREATE INDEX idx_acad_cnt_driver ON academy_contracts (career_id, driver_id)',
          'CREATE INDEX idx_acad_cnt_status ON academy_contracts (career_id, status)',
        ],
      })
      app.save(academyContractsCol)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('academy_contracts')
      app.delete(col)
    } catch (_) {}
  },
)
