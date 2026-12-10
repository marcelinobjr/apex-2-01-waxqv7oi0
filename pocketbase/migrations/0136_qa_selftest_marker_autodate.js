// pocketbase/migrations/0136_qa_selftest_marker_autodate.js
// APEX 2.01 — RD-V2-M1B-R3: adiciona autodate created/updated à coleção
// qa_selftest_runs (a 0135 não as incluiu, e o gatilho cron/consulta precisa
// de created para ordenar). Idempotente: só adiciona se o campo não existir.
migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('qa_selftest_runs')
    } catch (_) {
      console.log('[0136] coleção qa_selftest_runs ausente — no-op.')
      return
    }
    let changed = false
    const names = col.fields.allNames ? col.fields.allNames() : []
    if (names.indexOf('created') === -1) {
      col.fields.add(new AutodateField({ name: 'created', onCreate: true }))
      changed = true
    }
    if (names.indexOf('updated') === -1) {
      col.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))
      changed = true
    }
    if (changed) {
      app.save(col)
      console.log('[0136] autodate created/updated adicionados a qa_selftest_runs.')
    } else {
      console.log('[0136] autodates já presentes — no-op.')
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('qa_selftest_runs')
      const names = col.fields.allNames ? col.fields.allNames() : []
      if (names.indexOf('updated') !== -1) col.fields.removeByName('updated')
      if (names.indexOf('created') !== -1) col.fields.removeByName('created')
      app.save(col)
    } catch (_) {}
  },
)
