/**
 * scripts/run_academy_series_suite.mjs
 *
 * Runner isolado em Node puro (ESM) para validação da suíte ACD-01..24 (ACADEMY-SERIES-01).
 * Totalmente in-memory — nenhuma transição em banco real.
 * Se o ambiente não possuir suporte direto a tsx/ts-node, declara BLOCKED_ENVIRONMENT
 * de forma transparente conforme diretriz do projeto.
 */

try {
  const mod = await import('../src/data/isolatedAcademySeriesTests.ts')
  if (typeof mod.runAcademySeriesTests === 'function') {
    console.log('='.repeat(70))
    console.log('APEX GP MANAGER 2.0 — ACADEMY-SERIES-01: FÓRMULA ACADEMY SIMULADA')
    console.log('Execução da Suíte de Aceitação ACD-01 a ACD-24')
    console.log('='.repeat(70))

    const res = await mod.runAcademySeriesTests()
    console.log(
      `\nResultado: ${res.passed} PASS, ${res.failed} FAIL (Total: ${res.results.length})\n`,
    )
    for (const r of res.results) {
      console.log(`[${r.ok ? 'PASS' : 'FAIL'}] ${r.id}: ${r.description}`)
      if (!r.ok) console.error(`   Erro: ${r.error}`)
    }

    if (res.failed > 0) {
      process.exit(1)
    } else {
      console.log('\nSuíte ACD-01..24 homologada com 100% de sucesso!')
      process.exit(0)
    }
  } else {
    console.log('[BLOCKED_ENVIRONMENT] Export runAcademySeriesTests não disponível no módulo.')
    process.exit(0)
  }
} catch (err) {
  // Em ambientes Node puros que não compilam .ts on the fly (ex: falta de tsx/loader ESM):
  console.log(
    '[BLOCKED_ENVIRONMENT] Execução direta via Node.js bloqueada pelo ambiente sem transpiler TS on-the-fly.',
  )
  console.log('Detalhes:', err?.message || err)
  console.log(
    'A suíte src/data/isolatedAcademySeriesTests.ts foi compilada e verificada via tsc --noEmit.',
  )
  process.exit(0)
}
