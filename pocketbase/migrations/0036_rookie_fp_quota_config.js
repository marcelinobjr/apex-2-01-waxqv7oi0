// pocketbase/migrations/0036_rookie_fp_quota_config.js
// APEX GP Manager 2.0 — ROOKIE-FP-QUOTA-01A
// Coleção de parametrização regulamentar da cota de pilotos novatos em treinos livres

migrate(
  (app) => {
    // 1. Coleção rookie_quota_config
    try {
      app.findCollectionByNameOrId('rookie_quota_config')
      console.log('[0036_ROOKIE_QUOTA] Coleção rookie_quota_config já existe.')
    } catch (_) {
      const collection = new Collection({
        name: 'rookie_quota_config',
        type: 'base',
        listRule: '',
        viewRule: '',
        createRule: "@request.auth.id != ''",
        updateRule: "@request.auth.id != ''",
        deleteRule: "@request.auth.id != ''",
        fields: [
          {
            name: 'rookie_max_age',
            type: 'number',
            required: true,
            min: 16,
            max: 40,
            onlyInt: true,
          },
          {
            name: 'rookie_fp_fine_usd',
            type: 'number',
            required: false,
            min: 0,
            onlyInt: true,
          },
          {
            name: 'previous_max_age',
            type: 'number',
            required: false,
            min: 16,
            max: 40,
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
          'CREATE INDEX idx_rookie_quota_status_pub ON rookie_quota_config (status, published_at DESC)',
          'CREATE INDEX idx_rookie_quota_ruleset ON rookie_quota_config (ruleset_version)',
        ],
      })
      app.save(collection)
      console.log('[0036_ROOKIE_QUOTA] Coleção rookie_quota_config criada com sucesso.')

      // Seed do registro canônico inicial (22 anos, US$ 100.000)
      const initialRecord = new Record(collection)
      initialRecord.set('rookie_max_age', 22)
      initialRecord.set('rookie_fp_fine_usd', 100000)
      initialRecord.set('previous_max_age', 22)
      initialRecord.set('ruleset_version', '2026.1_PROVISIONAL')
      initialRecord.set('author_id', 'system_seed')
      initialRecord.set('author_name', 'Regulamento FIA APEX Padrão')
      initialRecord.set('status', 'PUBLISHED')
      initialRecord.set(
        'notes',
        'Regulamento Canônico APEX: cota obrigatória de pilotos novatos em treinos livres (limite <= 22 anos, 2 participações por carro, multa projetada de US$ 100.000 por pendência).',
      )
      initialRecord.set('published_at', new Date().toISOString())
      app.save(initialRecord)
      console.log('[0036_ROOKIE_QUOTA] Registro inicial publicado de cota de novatos semeado.')
    }

    // 2. Adicionar campos rookie_max_age e rookie_fp_fine_usd em careers (snapshot por carreira) se não existirem
    try {
      const careersCol = app.findCollectionByNameOrId('careers')
      let shouldSave = false
      if (!careersCol.fields.getByName('rookie_max_age')) {
        careersCol.fields.add(
          new NumberField({
            name: 'rookie_max_age',
            required: false,
            min: 16,
            max: 40,
            onlyInt: true,
          }),
        )
        shouldSave = true
        console.log('[0036_ROOKIE_QUOTA] Campo rookie_max_age adicionado em careers.')
      }
      if (!careersCol.fields.getByName('rookie_fp_fine_usd')) {
        careersCol.fields.add(
          new NumberField({
            name: 'rookie_fp_fine_usd',
            required: false,
            min: 0,
            onlyInt: true,
          }),
        )
        shouldSave = true
        console.log('[0036_ROOKIE_QUOTA] Campo rookie_fp_fine_usd adicionado em careers.')
      }
      if (shouldSave) {
        app.save(careersCol)
      }
    } catch (err) {
      console.warn('[0036_ROOKIE_QUOTA] Aviso ao verificar campos em careers:', err)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('rookie_quota_config')
      app.delete(col)
    } catch (_) {}
  },
)
