/// <reference path="../pb_data/types.d.ts" />

// EXECUTOR ONE-SHOT da recuperação RD-02 na carreira ativa (rodada autorizada).
// Roda via cron com guarda idempotente: se o laudo 'RD02-RECOVERY-REPORT' já
// existe, não faz nada. Será removido da árvore após a execução confirmada.
//
// Fluxo (tudo inline — JSVM: callbacks em pool separado):
//   1. POST /backend/v1/qa/rd02-recover (phase=BEFORE) — tira o snapshot ANTES,
//      executa a recuperação transacional e devolve snapshot_id + resultados.
//   2. POST phase=AFTER snapshot_only=true — snapshot DEPOIS.
//   3. Compara os dois snapshots em código e grava o laudo comparativo
//      (suite='RD02-RECOVERY-REPORT') em qa_selftest_runs.
cronAdd('rd02_recovery_execute_once', '*/2 * * * *', () => {
  // guarda: já executou?
  let jaFeito = []
  try {
    jaFeito = $app.findRecordsByFilter(
      'qa_selftest_runs',
      "suite = 'RD02-RECOVERY-REPORT'",
      '-created',
      1,
      0,
    )
  } catch (_) {
    jaFeito = []
  }
  if (jaFeito.length > 0) return

  const credencial = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  if (!credencial || !baseUrl) {
    console.log('[rd02-recovery-execute] credencial/URL ausente — nada a fazer neste ciclo.')
    return
  }

  const CAREER = 'j55rjzknyonyep6'
  const AUTORIZACAO =
    'Autorizo expressamente a recuperação da carreira ativa, utilizando o procedimento homologado no RD-02, versão 0.0.1033.'

  try {
    // ---- 1. recuperação (phase=BEFORE: snapshot + mutação transacional) ----
    const res = $http.send({
      url: baseUrl + '/backend/v1/qa/rd02-recover',
      method: 'POST',
      timeout: 300,
      headers: { 'Content-Type': 'application/json', 'x-apex-qa-token': credencial },
      body: JSON.stringify({
        career_id: CAREER,
        RD02_FORCE_ACTIVE: 'true',
        autorizacao_expressa: AUTORIZACAO,
        phase: 'BEFORE',
      }),
    })
    let rec = null
    try {
      rec = JSON.parse(res.raw ? res.raw.toString() : String(res.body))
    } catch (_) {
      rec = null
    }
    console.log(
      '[rd02-recovery-execute] recover HTTP ' +
        res.statusCode +
        ' success=' +
        String(rec && rec.success),
    )
    if (!rec || rec.success !== true) {
      console.log(
        '[rd02-recovery-execute] recuperação não concluída: ' +
          JSON.stringify(rec || {}).slice(0, 600),
      )
      return
    }

    // ---- 2. snapshot AFTER ----
    let snapAfterId = null
    try {
      const res2 = $http.send({
        url: baseUrl + '/backend/v1/qa/rd02-recover',
        method: 'POST',
        timeout: 300,
        headers: { 'Content-Type': 'application/json', 'x-apex-qa-token': credencial },
        body: JSON.stringify({ career_id: CAREER, phase: 'AFTER', snapshot_only: true }),
      })
      let r2 = null
      try {
        r2 = JSON.parse(res2.raw ? res2.raw.toString() : String(res2.body))
      } catch (_) {
        r2 = null
      }
      if (r2 && r2.success === true) snapAfterId = r2.snapshot_id
    } catch (_) {}

    // ---- 3. comparação antes/depois em código ----
    function lerSnap(id) {
      try {
        const r = $app.findRecordById('qa_selftest_runs', id)
        const d = r.get('detail')
        return typeof d === 'string' ? JSON.parse(d) : d
      } catch (_) {
        return null
      }
    }
    const antes = lerSnap(rec.snapshot_id) || {}
    const depois = snapAfterId ? lerSnap(snapAfterId) || {} : {}

    const mapaPorId = function (lista) {
      const m = {}
      for (let i = 0; i < (lista || []).length; i++) m[String(lista[i].id)] = lista[i]
      return m
    }
    const projAntes = mapaPorId(antes.projects)
    const projDepois = mapaPorId(depois.projects)

    const comparacaoProjetos = []
    const ids = []
    for (const k in projAntes) ids.push(k)
    for (const k in projDepois) if (!projAntes[k]) ids.push(k)
    for (let i = 0; i < ids.length; i++) {
      const a = projAntes[ids[i]] || {}
      const d = projDepois[ids[i]] || {}
      comparacaoProjetos.push({
        id: ids[i],
        nome: d.name || a.name || '',
        engine: d.engine || a.engine || '',
        status_antes: a.status || '',
        status_depois: d.status || '',
        rounds_antes: a.rounds_remaining,
        rounds_depois: d.rounds_remaining,
        progresso_antes: a.progress_pct,
        progresso_depois: d.progress_pct,
        spent_cash_antes: a.spent_cash,
        spent_cash_depois: d.spent_cash,
        mudou:
          (a.status || '') !== (d.status || '') ||
          a.rounds_remaining !== d.rounds_remaining ||
          a.progress_pct !== d.progress_pct ||
          a.spent_cash !== d.spent_cash,
      })
    }

    const finAntes = antes.finance || {}
    const finDepois = depois.finance || {}
    const financaIgual =
      finAntes.cash_balance === finDepois.cash_balance &&
      finAntes.reserved_cash === finDepois.reserved_cash &&
      finAntes.cost_cap_budget === finDepois.cost_cap_budget &&
      finAntes.cost_cap_spent === finDepois.cost_cap_spent &&
      finAntes.reserved_cost_cap === finDepois.reserved_cost_cap

    const compsDepois = depois.components || []
    const compsSemSpec = compsDepois.filter(function (cc) {
      return !cc.specification_id
    }).length

    const tudoOk =
      financaIgual &&
      comparacaoProjetos.every(function (p) {
        return String(p.engine) !== 'v2' || p.spent_cash_antes === p.spent_cash_depois
      })

    // ---- laudo comparativo ----
    try {
      const qcol = $app.findCollectionByNameOrId('qa_selftest_runs')
      const laudo = new Record(qcol)
      laudo.set('suite', 'RD02-RECOVERY-REPORT')
      laudo.set('status', tudoOk ? 'PASSED' : 'FAILED')
      laudo.set('passed_count', tudoOk ? 1 : 0)
      laudo.set('executed_count', 1)
      laudo.set('detail', {
        career_id: CAREER,
        snapshot_before_id: rec.snapshot_id,
        snapshot_after_id: snapAfterId,
        autorizacao_expressa: AUTORIZACAO,
        financa_antes: finAntes,
        financa_depois: finDepois,
        financa_intacta: financaIgual,
        projetos: comparacaoProjetos,
        recovered: rec.recovered || [],
        validated: rec.validated || [],
        skipped: rec.skipped || [],
        errors: rec.errors || [],
        componentes_sem_specification_id: compsSemSpec,
        total_componentes: compsDepois.length,
        gerado_em: new Date().toISOString(),
      })
      $app.save(laudo)
    } catch (eLaudo) {
      console.log('[rd02-recovery-execute] falha ao gravar laudo: ' + String(eLaudo))
    }
  } catch (e) {
    console.log(
      '[rd02-recovery-execute] erro no ciclo: ' + (e && e.message ? e.message : String(e)),
    )
  }
})
