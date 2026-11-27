// pocketbase/migrations/0029_official_calendars_and_weekend_formats.js
// APEX GP Manager 2.0 — ADM-CALENDAR-01
// Coleção official_calendars e campos de formato de fim de semana

migrate(
  (app) => {
    // 1. Coleção official_calendars
    try {
      app.findCollectionByNameOrId('official_calendars')
      console.log('[0029_CALENDARS] Coleção official_calendars já existe.')
    } catch (_) {
      const officialCalendars = new Collection({
        name: 'official_calendars',
        type: 'base',
        listRule: '',
        viewRule: '',
        createRule: "@request.auth.id != ''",
        updateRule: "@request.auth.id != ''",
        deleteRule: "@request.auth.id != ''",
        fields: [
          { name: 'year', type: 'number', required: true, min: 2020, max: 2050, onlyInt: true },
          { name: 'universe_type', type: 'text', required: true, min: 2, max: 40 },
          { name: 'version', type: 'number', required: true, min: 1, max: 999, onlyInt: true },
          {
            name: 'status',
            type: 'select',
            required: true,
            values: ['DRAFT', 'PUBLISHED', 'ARCHIVED'],
            maxSelect: 1,
          },
          { name: 'name', type: 'text', required: false, min: 0, max: 120 },
          { name: 'rounds_count', type: 'number', required: true, min: 1, max: 50, onlyInt: true },
          {
            name: 'sprints_count',
            type: 'number',
            required: false,
            min: 0,
            max: 50,
            onlyInt: true,
          },
          { name: 'rounds', type: 'json' },
          { name: 'notes', type: 'text', required: false },
          { name: 'published_at', type: 'text', required: false },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_off_cal_year_univ ON official_calendars (year, universe_type)',
          'CREATE INDEX idx_off_cal_status ON official_calendars (status)',
        ],
      })
      app.save(officialCalendars)
      console.log('[0029_CALENDARS] Coleção official_calendars criada com sucesso.')
    }

    // 2. Adicionar campos calendar_frozen em careers se não existir
    try {
      const careersCol = app.findCollectionByNameOrId('careers')
      let changedCareers = false
      if (!careersCol.fields.getByName('calendar_frozen')) {
        careersCol.fields.add(
          new JSONField({
            name: 'calendar_frozen',
            maxSize: 2097152, // 2MB
          }),
        )
        changedCareers = true
      }
      if (changedCareers) {
        app.save(careersCol)
        console.log('[0029_CALENDARS] Campo calendar_frozen adicionado em careers.')
      }
    } catch (err) {
      console.warn('[0029_CALENDARS] Erro ao atualizar careers:', err)
    }

    // 3. Adicionar campos weekend_format e sessions_planned em season_events se não existirem
    try {
      const eventsCol = app.findCollectionByNameOrId('season_events')
      let changedEvents = false
      if (!eventsCol.fields.getByName('weekend_format')) {
        eventsCol.fields.add(
          new TextField({
            name: 'weekend_format',
            required: false,
            min: 0,
            max: 30,
          }),
        )
        changedEvents = true
      }
      if (!eventsCol.fields.getByName('sessions_planned')) {
        eventsCol.fields.add(
          new JSONField({
            name: 'sessions_planned',
            maxSize: 1048576,
          }),
        )
        changedEvents = true
      }
      if (changedEvents) {
        app.save(eventsCol)
        console.log(
          '[0029_CALENDARS] Campos weekend_format e sessions_planned adicionados em season_events.',
        )
      }
    } catch (err) {
      console.warn('[0029_CALENDARS] Erro ao atualizar season_events:', err)
    }
  },
  (app) => {
    try {
      const cal = app.findCollectionByNameOrId('official_calendars')
      app.delete(cal)
    } catch (_) {}
  },
)
