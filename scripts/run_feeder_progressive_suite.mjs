#!/usr/bin/env node

/**
 * Script de Execução Canônica da Suíte FPR-01..30 (FEEDER-PROGRESSIVE-01)
 * Executa testes determinísticos isolados sem dependência de rede ou banco ativo.
 */

import { runFullFeederProgressiveSuiteAsync } from '../src/data/isolatedFeederProgressiveTests.ts'

async function main() {
  console.log('====================================================')
  console.log('APEX GP MANAGER 2.0 — SUÍTE FEEDER-PROGRESSIVE-01')
  console.log('Testes Canônicos de Categorias de Base Progressivas (FPR-01..30)')
  console.log('====================================================\n')

  try {
    const results = await runFullFeederProgressiveSuiteAsync()
    let passedCount = 0

    for (const r of results) {
      const status = r.passed ? '✓ PASS' : '✗ FAIL'
      if (r.passed) passedCount++
      console.log(`[${status}] ${r.code} - ${r.name}`)
      console.log(`       Detalhe: ${r.details}\n`)
    }

    console.log('----------------------------------------------------')
    console.log(`Resultado Final: ${passedCount}/${results.length} testes aprovados.`)
    console.log('----------------------------------------------------')

    if (passedCount === results.length) {
      console.log('\n>>> HOMOLOGAÇÃO DA SUÍTE FEEDER-PROGRESSIVE-01 BEM-SUCEDIDA! <<<\n')
      process.exit(0)
    } else {
      console.error('\n>>> FALHA NA SUÍTE FEEDER-PROGRESSIVE-01! <<<')
      process.exit(1)
    }
  } catch (err) {
    console.error('Erro fatal ao executar a suíte:', err)
    process.exit(1)
  }
}

main()
