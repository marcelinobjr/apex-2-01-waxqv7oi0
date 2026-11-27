// pocketbase/migrations/0035_aero_wear_config.js
// APEX GP Manager 2.0 — ADM-COMPONENT-WEAR-TUNING-01
// Coleção de parametrização regulamentar do desgaste de assoalho e difusor e snapshot por carreira

migrate(
  (app) => {
    // 1. Coleção aero_wear_config
    try {
      app.findCollectionByNameOrId('aero_wear_config')
      console.log('[0035_AERO_WEAR] Coleção aero_wear_config já existe.')
    } catch (_) {
      const collection = new Collection({
        name: 'aero_wear_config',
        type: 'base',
        listRule: '',
        viewRule: '',
        createRule: "@request.auth.id != ''",
        updateRule: "@request.auth.id != ''",
        deleteRule: "@request.auth.id != ''",
        fields: [
          {
            name: 'multiplier',
            type: 'number',
            required: true,
            min: 0.5,
            max: 2.0,
            onlyInt: false,
          },
          {
            name: 'base_floor_wear_per_km',
            type: 'number',
            required: true,
            min: 0.001,
            max: 1.0,
            onlyInt: false,
          },
          {
            name: 'base_diffuser_wear_per_km',
            type: 'number',
            required: true,
            min: 0.001,
            max: 1.0,
            onlyInt: false,
          },
          {
            name: 'effective_floor_wear_per_km',
            type: 'number',
            required: true,
            min: 0.001,
            max: 1.0,
            onlyInt: false,
          },
          {
            name: 'effective_diffuser_wear_per_km',
            type: 'number',
            required: true,
            min: 0.001,
            max: 1.0,
            onlyInt: false,
          },
          {
            name: 'previous_multiplier',
            type: 'number',
            required: false,
            min: 0.5,
            max: 2.0,
            onlyInt: false,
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
          'CREATE INDEX idx_aero_wear_status_pub ON aero_wear_config (status, published_at DESC)',
          'CREATE INDEX idx_aero_wear_ruleset ON aero_wear_config (ruleset_version)',
        ],
      })
      app.save(collection)
      console.log('[0035_AERO_WEAR] Coleção aero_wear_config criada com sucesso.')

      // Seed do registro canônico inicial (100% / multiplicador 1.0)
      const initialRecord = new Record(collection)
      initialRecord.set('multiplier', 1.0)
      initialRecord.set('base_floor_wear_per_km', 0.022)
      initialRecord.set('base_diffuser_wear_per_km', 0.02)
      initialRecord.set('effective_floor_wear_per_km', 0.022)
      initialRecord.set('effective_diffuser_wear_per_km', 0.02)
      initialRecord.set('previous_multiplier', 1.0)
      initialRecord.set('ruleset_version', '2026.1_PROVISIONAL')
      initialRecord.set('author_id', 'system_seed')
      initialRecord.set('author_name', 'Regulamento FIA APEX Padrão')
      initialRecord.set('status', 'PUBLISHED')
      initialRecord.set(
        'notes',
        'Calibração canônica inicial de fábrica: 100% (Assoalho 0,022%/km, Difusor 0,020%/km).',
      )
      initialRecord.set('published_at', new Date().toISOString())
      app.save(initialRecord)
      console.log('[0035_AERO_WEAR] Registro inicial publicado de assoalho/difusor semeado.')
    }

    // 2. Adicionar campo aero_wear_multiplier em careers (snapshot por carreira) se não existir
    try {
      const careersCol = app.findCollectionByNameOrId('careers')
      if (!careersCol.fields.getByName('aero_wear_multiplier')) {
        careersCol.fields.add(
          new NumberField({
            name: 'aero_wear_multiplier',
            required: false,
            min: 0.5,
            max: 2.0,
            onlyInt: false,
          }),
        )
        app.save(careersCol)
        console.log('[0035_AERO_WEAR] Campo aero_wear_multiplier adicionado em careers.')
      }
    } catch (err) {
      console.warn('[0035_AERO_WEAR] Aviso ao verificar campo em careers:', err)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('aero_wear_config')
      app.delete(col)
    } catch (_) {}
  },
)
