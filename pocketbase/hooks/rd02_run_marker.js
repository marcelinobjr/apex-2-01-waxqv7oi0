// pocketbase/hooks/rd02_run_marker.js
// APEX 2.01 — RD-02: laudo persistido de cada execução da suíte RD01–RD08.
// Roda quando a rota /backend/v1/qa/rd02-homolog termina (pós-commit do finally).
// Persiste em qa_selftest_runs (suite = 'RD02-HOMOLOG') o laudo completo com
// resultado INDIVIDUAL RD01–RD08, para leitura direta via consulta sem depender
// do JSON truncado dos logs.
//
// LEMBRETE CRÍTICO JSVM: callback roda em pool VM separado — toda a lógica
// está INLINE no corpo do callback (nenhum helper/top-level var).

onRecordAfterCreateSuccess((e) => {
  const rec = e.record
  if (!rec || rec.collection().name !== 'rd02_suite_runs') return e.next()
  try {
    let payload = {}
    try {
      payload = rec.get('payload') || {}
    } catch (_) {
      payload = {}
    }
    const result = payload && payload.results ? payload.results : []

    const col = $app.findCollectionByNameOrId('qa_selftest_runs')
    const laudo = new Record(col)
    laudo.set('suite', 'RD02-HOMOLOG')
    laudo.set('status', payload.allPassed === true ? 'PASSED' : 'FAILED')
    laudo.set('passed_count', Math.floor(Number(payload.passedCount || 0)))
    laudo.set('executed_count', Math.floor(Number(payload.executedCount || 0)))
    laudo.set('detail', {
      suite: 'RD02-HOMOLOG',
      allPassed: payload.allPassed === true,
      total: Math.floor(Number(payload.total || 8)),
      results: Array.isArray(result) ? result : [],
    })
    $app.save(laudo)
  } catch (err) {
    console.log(
      '[RD02-RUN-MARKER] falha ao persistir laudo: ' +
        (err && err.message ? err.message : String(err)),
    )
  }
  return e.next()
}, 'rd02_suite_runs')
