// pocketbase/migrations/0137_qa_selftest_marker_optional_counts.js
// APEX 2.01 — RD-V2-M1B-R3: correção da persistência do laudo de QA.
//
// CAUSA-RAIZ COMPROVADA (logs de hooks/crons 2026-12-10 05:57–06:03Z): os campos
// numéricos passed_count/executed_count eram `required`, e no PocketBase um campo
// numérico required rejeita o valor 0 ("cannot be blank") — o marcador RUNNING
// (0/0) e qualquer laudo com contagem zero nunca persistiam, abortando o ciclo
// inteiro do gatilho antes do desfecho.
//
// CORREÇÃO: remove o `required` dos dois campos numéricos (a validação real de
// contagem é feita no próprio gatilho, que grava números sempre). Idempotente.
migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('qa_selftest_runs')
    } catch (_) {
      console.log('[0137] coleção qa_selftest_runs ausente — no-op.')
      return
    }
    let changed = false
    const passed = col.fields.getByName('passed_count')
    if (passed && passed.required) {
      passed.required = false
      changed = true
    }
    const executed = col.fields.getByName('executed_count')
    if (executed && executed.required) {
      executed.required = false
      changed = true
    }
    if (changed) {
      app.save(col)
      console.log('[0137] required removido de passed_count/executed_count em qa_selftest_runs.')
    } else {
      console.log('[0137] campos já opcionais — no-op.')
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('qa_selftest_runs')
      const passed = col.fields.getByName('passed_count')
      const executed = col.fields.getByName('executed_count')
      if (passed) passed.required = true
      if (executed) executed.required = true
      app.save(col)
    } catch (_) {}
  },
)
