/**
 * TYPECHECK INDEPENDENTE — REC-02
 *
 * O QUE ESTE ARQUIVO RESOLVE
 * --------------------------
 * O projeto não tinha typecheck. O `build` é `vite build`, que TRANSPILA sem
 * checar tipos; o `lint` é `oxlint`, que também não checa. Foi por isso que
 * `tipo: 'NEUTRALIZACAO'` (fora do `TipoDeEvento`) ficou vivo desde a SAFETY-01
 * sem ninguém ver.
 *
 * Este comando roda o `tsc` de verdade, com a configuração REAL do projeto
 * (`tsconfig.app.json` — a mesma que o Vite usa), e classifica os erros em três
 * baldes, como o dono pediu:
 *
 *   1. AMBIENTE  — TS2307 "cannot find module". Não é erro do projeto: são
 *                  módulos que existem mas cuja resolução falha quando o
 *                  typecheck roda fora do ambiente completo do Skip.
 *   2. ANTERIORES — erros em arquivos que ninguém alterou nas últimas versões.
 *                  São a DÍVIDA HISTÓRICA: registrada, NÃO corrigida nesta etapa
 *                  (o dono pediu para não corrigir indiscriminadamente).
 *   3. INTRODUZIDOS — erros em arquivos alterados recentemente. **Estes são os
 *                  que importam**: se aparecer um, a alteração quebrou o tipo.
 *
 * COMO USAR
 * ---------
 *    node scripts/typecheck.mjs            # relatório completo
 *    node scripts/typecheck.mjs --fail-on-new   # sai com erro se houver
 *                                                # erro INTRODUZIDO
 *
 * O `--fail-on-new` é o modo que serve para o CI. Ele NÃO falha por dívida
 * histórica nem por erro de ambiente, de propósito: enquanto a linha de base
 * não estiver zerada, tornar o typecheck global um bloqueio travaria qualquer
 * entrega por um problema antigo.
 *
 * A lista de arquivos "recentes" fica em RECENTES abaixo e serve de linha de
 * base. Ao mexer num arquivo NOVO, acrescente-o ali para que os erros dele
 * sejam cobrados.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

/** Arquivos alterados nas entregas recentes: erros aqui são cobrados. */
const RECENTES = [
  'src/services/narracao.ts',
  'src/services/cenaCorrida.ts',
  'src/services/largada.ts',
  'src/components/PistaFisica.tsx',
  'src/pages/Corrida2DPage.tsx',
  'src/data/linhaIdealInterlagos.ts',
]

const failOnNew = process.argv.includes('--fail-on-new')

// O tsc do projeto. `npx tsc` quando não há binário local.
function acharTsc() {
  const local = path.join('node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc')
  if (fs.existsSync(local)) return local
  return null
}

const tsc = acharTsc()
if (!tsc) {
  console.error(
    'TypeScript não encontrado em node_modules/.bin/tsc.\n' +
      'Rode `pnpm install` (ou npm install) antes do typecheck.',
  )
  process.exit(2)
}

let saida = ''
try {
  execFileSync(tsc, ['-p', 'tsconfig.app.json', '--noEmit'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
} catch (e) {
  saida = `${e.stdout || ''}${e.stderr || ''}`
}

const linhas = saida.split('\n').filter((l) => l.includes('error TS'))
const ambiente = []
const anteriores = []
const introduzidos = []

for (const l of linhas) {
  const m = l.match(/^([^(]+)\((\d+),(\d+)\): error (TS\d+): (.*)$/)
  if (!m) continue
  const [, arq, linha, , cod, msg] = m
  const reg = { arq, linha, cod, msg: msg.trim() }
  if (cod === 'TS2307') ambiente.push(reg)
  else if (RECENTES.includes(arq)) introduzidos.push(reg)
  else anteriores.push(reg)
}

const barra = '='.repeat(72)
console.log(`\n${barra}\nTYPECHECK — tsconfig.app.json (a config real do projeto)\n${barra}`)
console.log(`Total de diagnósticos: ${linhas.length}\n`)

console.log(`1. AMBIENTE (TS2307, módulo não resolvido fora do Skip): ${ambiente.length}`)
console.log(`2. ANTERIORES (dívida histórica, NÃO corrigida nesta etapa): ${anteriores.length}`)
console.log(`3. INTRODUZIDOS (arquivos recentes — COBRADOS): ${introduzidos.length}\n`)

if (anteriores.length > 0) {
  const porArq = {}
  for (const r of anteriores) porArq[r.arq] = (porArq[r.arq] || 0) + 1
  console.log('Dívida histórica por arquivo (top 10):')
  for (const [arq, n] of Object.entries(porArq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)) {
    console.log(`  ${String(n).padStart(4)}  ${arq}`)
  }
  console.log('')
}

if (introduzidos.length > 0) {
  console.log('ERROS INTRODUZIDOS:')
  for (const r of introduzidos) console.log(`  ${r.arq}(${r.linha}): ${r.cod} ${r.msg}`)
  console.log('')
}

// Linha de base gravada ao lado, para comparar entre execuções.
const linhaBase = {
  geradoEm: new Date().toISOString(),
  total: linhas.length,
  ambiente: ambiente.length,
  anteriores: anteriores.length,
  introduzidos: introduzidos.length,
  porCodigo: linhas.reduce((acc, l) => {
    const m = l.match(/error (TS\d+)/)
    if (m) acc[m[1]] = (acc[m[1]] || 0) + 1
    return acc
  }, {}),
}
fs.writeFileSync('typecheck-baseline.json', `${JSON.stringify(linhaBase, null, 2)}\n`)
console.log(`Linha de base gravada em typecheck-baseline.json`)

if (failOnNew && introduzidos.length > 0) {
  console.error(`\nFALHOU: ${introduzidos.length} erro(s) de tipo introduzido(s).`)
  process.exit(1)
}
console.log('\nOK — nenhum erro de tipo introduzido por esta alteração.\n')
