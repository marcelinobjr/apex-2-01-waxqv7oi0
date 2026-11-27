// pocketbase/migrations/0037_superlicence_config.js
// APEX GP Manager 2.0 — ACADEMY-01C1 (BLOCO B)
// Coleção de parametrização regulamentar da Superlicença e Quilometragem Homologada FIA APEX

migrate(
  (app) => {
    // 1. Coleção superlicence_config
    try {
      app.findCollectionByNameOrId('superlicence_config')
      console.log('[0037_SUPERLICENCE_CONFIG] Coleção superlicence_config já existe.')
    } catch (_) {
      const collection = new Collection({
        name: 'superlicence_config',
        type: 'base',
        listRule: '',
        viewRule: '',
        createRule: "@request.auth.id != ''",
        updateRule: "@request.auth.id != ''",
        deleteRule: "@request.auth.id != ''",
        fields: [
          {
            name: 'min_age_provisional_fp',
            type: 'number',
            required: true,
            min: 15,
            max: 25,
            onlyInt: true,
          },
          {
            name: 'min_km_provisional_fp',
            type: 'number',
            required: true,
            min: 100,
            max: 2000,
            onlyInt: true,
          },
          {
            name: 'min_age_full_superlicence',
            type: 'number',
            required: true,
            min: 15,
            max: 25,
            onlyInt: true,
          },
          {
            name: 'min_km_full_superlicence',
            type: 'number',
            required: true,
            min: 300,
            max: 5000,
            onlyInt: true,
          },
          {
            name: 'superlicence_fee_usd',
            type: 'number',
            required: false,
            min: 0,
            onlyInt: true,
          },
          {
            name: 'academy_max_age_inclusive',
            type: 'number',
            required: true,
            min: 18,
            max: 30,
            onlyInt: true,
          },
          {
            name: 'ruleset_version',
            type: 'text',
            required: true,
            min: 1,
            max: 60,
          },
          {
            name: 'author_id',
            type: 'text',
            required: false,
            max: 60,
          },
          {
            name: 'author_name',
            type: 'text',
            required: false,
            max: 120,
          },
          {
            name: 'status',
            type: 'select',
            required: true,
            values: ['PUBLISHED', 'ARCHIVED'],
            maxSelect: 1,
          },
          {
            name: 'notes',
            type: 'text',
            required: false,
            max: 1000,
          },
          {
            name: 'published_at',
            type: 'text',
            required: false,
            max: 60,
          },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_sl_status_pub ON superlicence_config (status, published_at DESC)',
          'CREATE INDEX idx_sl_ruleset ON superlicence_config (ruleset_version)',
        ],
      })
      app.save(collection)
      console.log('[0037_SUPERLICENCE_CONFIG] Coleção superlicence_config criada com sucesso.')

      // Seed do registro canônico inicial FIA APEX (17 anos, 300 km TL1, 1.200 km SL, US$ 50.000 taxa, 22 anos Academia)
      const initialRecord = new Record(collection)
      initialRecord.set('min_age_provisional_fp', 17)
      initialRecord.set('min_km_provisional_fp', 300)
      initialRecord.set('min_age_full_superlicence', 17)
      initialRecord.set('min_km_full_superlicence', 1200)
      initialRecord.set('superlicence_fee_usd', 50000)
      initialRecord.set('academy_max_age_inclusive', 22)
      initialRecord.set('ruleset_version', '2026.1_PROVISIONAL')
      initialRecord.set('author_id', 'system_seed')
      initialRecord.set('author_name', 'Regulamento FIA APEX Padrão')
      initialRecord.set('status', 'PUBLISHED')
      initialRecord.set(
        'notes',
        'Regulamento Canônico APEX ACADEMY-01C1: TL1 (17a/300km), Superlicença (17a/1200km, US$ 50k), Academia <= 22a.',
      )
      initialRecord.set('published_at', new Date().toISOString())
      app.save(initialRecord)
      console.log('[0037_SUPERLICENCE_CONFIG] Registro inicial publicado de Superlicença semeado.')
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('superlicence_config')
      app.delete(col)
    } catch (_) {}
  },
)
