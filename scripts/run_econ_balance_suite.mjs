/**
 * scripts/run_econ_balance_suite.mjs
 *
 * Runner CLI da suíte isolada de testes de balanceamento econômico REC-02 & REC-03 (ECON-BALANCE-01-B/C).
 * Padrão canônico idêntico a run_econ_audit_suite.mjs, run_fin_sponsor_suite.mjs, etc.
 *
 * Execução: node scripts/run_econ_balance_suite.mjs
 */

import { executeEconBalanceTestSuite } from '../src/data/isolatedEconBalanceTests.ts'

async function main() {
  console.log('='.repeat(80))
  console.log('APEX GP MANAGER 2.0 — SUÍTE ISOLADA ECON-BALANCE-01-B/C/D/E')
  console.log('REC-02 + REC-03 + REC-04 + Salários de Fundo de Grid & Recuperação (SAL-01..12)')
  console.log('='.repeat(80))
  console.log(`Início: ${new Date().toISOString()}`)
  console.log('-'.repeat(80))

  try {
    const report = await executeEconBalanceTestSuite()

    const rec02 = report.scenarios.filter((s) => s.code.startsWith('REC02'))
    const rec03 = report.scenarios.filter((s) => s.code.startsWith('REC03'))
    const rec04 = report.scenarios.filter((s) => s.code.startsWith('REC04'))
    const sal = report.scenarios.filter((s) => s.code.startsWith('SAL-'))

    console.log(
      `\n--- REC-02: COMPONENTES E POWER UNITS (${rec02.filter((s) => s.passed).length}/${rec02.length}) ---`,
    )
    for (const sc of rec02) {
      const statusIcon = sc.passed ? 'PASS' : 'FAIL'
      console.log(`[${statusIcon}] ${sc.code} — ${sc.title}`)
      console.log(`       ${sc.message}`)
    }

    console.log(
      `\n--- REC-03: PATROCÍNIOS E RECEITAS COMERCIAIS (${rec03.filter((s) => s.passed).length}/${rec03.length}) ---`,
    )
    for (const sc of rec03) {
      const statusIcon = sc.passed ? 'PASS' : 'FAIL'
      console.log(`[${statusIcon}] ${sc.code} — ${sc.title}`)
      console.log(`       ${sc.message}`)
    }

    console.log(
      `\n--- REC-04: CUSTOS OPERACIONAIS ESTRUTURAIS RECORRENTES (${rec04.filter((s) => s.passed).length}/${rec04.length}) ---`,
    )
    for (const sc of rec04) {
      const statusIcon = sc.passed ? 'PASS' : 'FAIL'
      console.log(`[${statusIcon}] ${sc.code} — ${sc.title}`)
      console.log(`       ${sc.message}`)
      if (sc.details) {
        console.log(`       Detalhes: ${JSON.stringify(sc.details)}`)
      }
    }

    console.log(
      `\n--- ECON-BALANCE-01-E: SALÁRIOS DE FUNDO DE GRID E RECUPERAÇÃO (${sal.filter((s) => s.passed).length}/${sal.length}) ---`,
    )
    for (const sc of sal) {
      const statusIcon = sc.passed ? 'PASS' : 'FAIL'
      console.log(`[${statusIcon}] ${sc.code} — ${sc.title}`)
      console.log(`       ${sc.message}`)
      if (sc.details) {
        console.log(`       Detalhes: ${JSON.stringify(sc.details)}`)
      }
    }

    console.log('-'.repeat(80))
    console.log(`Total de Cenários: ${report.totalChecks}`)
    console.log(`Aprovados:         ${report.checksPassed}`)
    console.log(`Status Global:     ${report.passed ? 'PASS' : 'FAIL'}`)
    console.log('='.repeat(80))

    if (!report.passed) {
      process.exit(1)
    }
  } catch (err) {
    console.error('Erro fatal ao executar a suíte isolada de balanceamento econômico:', err)
    process.exit(1)
  }
}

main()
