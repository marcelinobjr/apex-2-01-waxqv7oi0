// pocketbase/migrations/0135_qa_selftest_marker.js
// APEX 2.01 — RD-V2-M1B-R3: coleção de trava de execução única dos selftests M1A/M1B.
//
// POR QUE EXISTE: o gatilho cron (rd_qa_autorun.js) precisa de um marcador
// persistente para saber que a suíte já rodou com sucesso no ambiente de
// desenvolvimento e, a partir daí, permanecer silencioso. Coleção própria de QA,
// sem relação com dados de carreiras reais; regras superuser-only (nenhum cliente
// autenticado acessa). Idempotente: se a coleção já existe, a migração é no-op.
//
migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('qa_selftest_runs')
    } catch (_) {
      col = null
    }
    if (col) {
      console.log('[0135_qa_selftest_marker] coleção qa_selftest_runs já existe (no-op).')
      return
    }

    col = new Collection({
      name: 'qa_selftest_runs',
      type: 'base',
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'suite', type: 'text', required: true, presentable: false },
        { name: 'status', type: 'text', required: true },
        { name: 'passed_count', type: 'number', required: true },
        { name: 'executed_count', type: 'number', required: true },
        { name: 'detail', type: 'json', maxSize: 2000000 },
        { name: 'auth_a_no_token', type: 'number' },
        { name: 'auth_b_bad_token', type: 'number' },
        { name: 'auth_c_valid_token', type: 'number' },
      ],
    })
    app.save(col)
    console.log('[0135_qa_selftest_marker] coleção qa_selftest_runs criada (superuser-only).')
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('qa_selftest_runs'))
    } catch (_) {}
  },
)
