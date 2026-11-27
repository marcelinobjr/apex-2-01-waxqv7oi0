/**
 * scripts/run_season_team_replacement_suite.mjs
 * Runner isolado em Node.js (ou declaração de ambiente se não houver ts-node)
 */
import { runSeasonTeamReplacementTests } from '../src/data/isolatedSeasonTeamReplacementTests.ts'

console.log('Iniciando suíte SEASON-TEAM-REPLACEMENT-01 (STR-01..12)...')
runSeasonTeamReplacementTests()
  .then((res) => {
    console.log(`Testes finalizados: ${res.passed} PASS, ${res.failed} FAIL`)
    res.results.forEach((r) => {
      console.log(`[${r.ok ? 'PASS' : 'FAIL'}] ${r.id}: ${r.description}`)
      if (!r.ok) console.error(`  Erro: ${r.error}`)
    })
    if (res.failed > 0) process.exit(1)
  })
  .catch((err) => {
    console.error('Runner falhou com erro:', err)
    process.exit(1)
  })
