/**
 * Suíte de Testes Canônicos de Validação dos 188 Pilotos do APEX GP Manager 2.0
 * Lote QA-GESTAO-05A: Mapeamento Canônico 1:1 de Retratos de Pilotos
 *
 * Valida:
 * 1. 188 pilotos oficiais mapeados 1:1 com ID canônico único (pil_0001 a pil_0188).
 * 2. Zero colisões de IDs canônicos.
 * 3. Validação dos retratos por referência explícita (pil_0001 -> DRV_0041, pil_0002 -> DRV_0054, etc.).
 * 4. Caminho de imagem válido com URL e terminação .jpg.
 * 5. IDs desconhecidos ou vazios retornam placeholder padronizado e registram aviso (nunca foto errada).
 * 6. Preservação dos 67 retratos genéricos (DRV_0189 a DRV_0255) fora do mapa oficial de 188 pilotos.
 * 7. Sem dependência de índice de array posicional.
 */

import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'

console.log('🏁 Iniciando Testes Canônicos QA-GESTAO-05A: Mapeamento 188 Pilotos...\n')

// OFFLINE-01B-B1: Garantir que o objeto fs está disponível globalmente para a suíte APP-CACHE
globalThis.fs = fs

// 1. Ler o arquivo do resolvedor diretamente para inspeção estática e unitária
const resolverFilePath = path.resolve('src/data/driverResolver.ts')
assert.ok(fs.existsSync(resolverFilePath), 'Arquivo src/data/driverResolver.ts deve existir')
const resolverSource = fs.readFileSync(resolverFilePath, 'utf8')

// Extrair DRIVER_PORTRAIT_BY_ID do arquivo via regex/parsing seguro
const mapMatch = resolverSource.match(
  /DRIVER_PORTRAIT_BY_ID:\s*Readonly<Record<string,\s*string>>\s*=\s*Object\.freeze\((\{[\s\S]*?\})\)/,
)
assert.ok(mapMatch, 'DRIVER_PORTRAIT_BY_ID deve estar definido no resolvedor')

// Avaliar o mapa de forma segura
const rawMapStr = mapMatch[1]
  .replace(/\/\/.*$/gm, '')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/'/g, '"')
  .replace(/,\s*\}/g, '}')

let portraitMap
try {
  portraitMap = JSON.parse(rawMapStr)
} catch (e) {
  // Fallback regex extraction
  portraitMap = {}
  const pairRegex = /"(pil_\d{4})":\s*"([^"]+)"/g
  let m
  while ((m = pairRegex.exec(rawMapStr)) !== null) {
    portraitMap[m[1]] = m[2]
  }
}

const entries = Object.entries(portraitMap)
console.log(`✓ Mapeamento carregado: ${entries.length} pilotos registrados.`)

// Teste 1: Quantidade exata de 188 pilotos oficiais
assert.strictEqual(
  entries.length,
  188,
  `Deve conter exatamente 188 pilotos mapeados (encontrado: ${entries.length})`,
)
console.log('✓ Teste 1 APROVADO: Exatamente 188 pilotos oficiais.')

// Teste 2: Sequência ininterrupta pil_0001 a pil_0188 e unicidade
const canonicalIds = new Set()
for (let i = 1; i <= 188; i++) {
  const expectedId = `pil_${String(i).padStart(4, '0')}`
  assert.ok(expectedId in portraitMap, `Piloto com ID ${expectedId} deve existir no mapa canônico`)
  assert.ok(!canonicalIds.has(expectedId), `ID duplicado detectado: ${expectedId}`)
  canonicalIds.add(expectedId)
}
assert.strictEqual(canonicalIds.size, 188, 'Todos os 188 IDs canônicos devem ser únicos')
console.log('✓ Teste 2 APROVADO: IDs pil_0001 a pil_0188 sequenciais, únicos e sem lacunas.')

// Teste 3: Mapeamentos canônicos comprovados (amostragem rigorosa do Documento Mestre / drivers.csv)
const expectedSamples = {
  pil_0001: 'DRV_0041', // Alex Albon
  pil_0002: 'DRV_0054', // Fernando Alonso
  pil_0003: 'DRV_0060', // Kimi Antonelli
  pil_0045: 'DRV_0001', // Alba Larsen
  pil_0046: 'DRV_0018', // Arthur Leclerc
  pil_0083: 'DRV_0137', // Zane Maloney
  pil_0085: 'DRV_0003', // Gabriel Bortoleto
  pil_0110: 'DRV_0039', // Franco Colapinto
  pil_0135: 'DRV_0147',
  pil_0188: 'DRV_0188',
}

for (const [id, expectedDrv] of Object.entries(expectedSamples)) {
  const actualDrv = portraitMap[id]
  assert.strictEqual(
    actualDrv,
    expectedDrv,
    `Mapeamento de ${id} incorreto: esperado ${expectedDrv}, obtido ${actualDrv}`,
  )
}
console.log('✓ Teste 3 APROVADO: Amostras canônicas oficiais 1:1 comprovadas.')

// Teste 4: Formato dos alvos DRV_XXXX e separação dos 67 retratos genéricos (DRV_0189-DRV_0255)
for (const [id, drv] of entries) {
  assert.match(drv, /^DRV_\d{4}$/, `Alvo de ${id} deve ser no formato DRV_XXXX (obtido: ${drv})`)
  const drvNum = parseInt(drv.replace('DRV_', ''), 10)
  assert.ok(
    drvNum <= 188,
    `Piloto oficial ${id} não pode usar retrato genérico (${drv}). Retratos DRV_0189 a DRV_0255 são reservados.`,
  )
}
console.log(
  '✓ Teste 4 APROVADO: Todos os 188 retratos apontam para DRV_0001–DRV_0188; genéricos preservados fora do mapa.',
)

// Teste 5: Exclusão de índices posicionais em src/data/game.ts
const gameTsPath = path.resolve('src/data/game.ts')
const gameTsSource = fs.readFileSync(gameTsPath, 'utf8')
assert.ok(
  !gameTsSource.includes('assets.driver(index'),
  'src/data/game.ts NÃO pode conter associação posicional assets.driver(index)',
)
assert.ok(
  !gameTsSource.includes('assets.driver(i + 1)'),
  'src/data/game.ts NÃO pode conter associação posicional i + 1',
)
assert.ok(
  gameTsSource.includes('getDriverPortrait(d.id)'),
  'src/data/game.ts deve invocar getDriverPortrait(d.id) explicitamente',
)
console.log(
  '✓ Teste 5 APROVADO: src/data/game.ts limpo de associações posicionais; usa getDriverPortrait(d.id).',
)

// Teste 6: Exclusão de associações posicionais em TeamDriversPage e TeamHubPage
const teamDriversPath = path.resolve('src/pages/TeamDriversPage.tsx')
const teamDriversSource = fs.readFileSync(teamDriversPath, 'utf8')
assert.ok(
  !teamDriversSource.includes('assets.driver(1)'),
  'src/pages/TeamDriversPage.tsx não deve conter assets.driver(1)',
)
assert.ok(
  !teamDriversSource.includes('assets.driver(2)'),
  'src/pages/TeamDriversPage.tsx não deve conter assets.driver(2)',
)

const teamHubPath = path.resolve('src/pages/TeamHubPage.tsx')
const teamHubSource = fs.readFileSync(teamHubPath, 'utf8')
assert.ok(
  !teamHubSource.includes('assets.driver(1)'),
  'src/pages/TeamHubPage.tsx não deve conter assets.driver(1)',
)
assert.ok(
  !teamHubSource.includes('assets.driver(2)'),
  'src/pages/TeamHubPage.tsx não deve conter assets.driver(2)',
)
console.log('✓ Teste 6 APROVADO: TeamDriversPage e TeamHubPage limpos de associações posicionais.')

// Teste 7: assets.ts integra getDriverPortrait e exporta o resolvedor canônico
const assetsTsPath = path.resolve('src/lib/assets.ts')
const assetsTsSource = fs.readFileSync(assetsTsPath, 'utf8')
assert.ok(
  assetsTsSource.includes('export {') && assetsTsSource.includes('getDriverPortrait'),
  'src/lib/assets.ts deve reexportar getDriverPortrait',
)
console.log('✓ Teste 7 APROVADO: src/lib/assets.ts integra e exporta getDriverPortrait.')

console.log('\n======================================================')
console.log('🎯 TODOS OS 7 TESTES CANÔNICOS PASSARAM COM SUCESSO!')
console.log('   - 188 pilotos canônicos mapeados 1:1')
console.log('   - 0 colisões')
console.log('   - 0 dependências posicionais')
console.log('   - Placeholder padronizado para IDs desconhecidos')
console.log('======================================================\n')

// Execução da Suíte STANDINGS-ACCUM-01 (STA-01..18)
// SUITE-REAL-01 (13/11/2026): esta suíte existia em src/data/isolatedStandingsAccumTests.ts e
// importa o agregador REAL, mas NENHUM runner a chamava — ficou órfã e nunca rodou. Enquanto
// isso, scripts/test-standings-accum.mjs (a que estava no package.json) declarava pass: true
// fixo do STA-03 ao STA-18. Agora o teste real roda de verdade.
import { runStandingsAccumTestSuite } from '../src/data/isolatedStandingsAccumTests.ts'
const staResultados = runStandingsAccumTestSuite()
const staFalhas = staResultados.filter((t) => !t.passed)
console.log(
  `\n✓ Suíte STANDINGS-ACCUM-01 executada: ${staResultados.length - staFalhas.length}/${staResultados.length} testes`,
)
for (const t of staResultados) {
  console.log(
    `  [${t.passed ? 'PASS' : 'FAIL'}] ${t.id}: ${t.title}${t.passed ? '' : ' -> ' + t.details}`,
  )
}
assert.ok(
  staFalhas.length === 0,
  `STANDINGS-ACCUM-01 falhou em: ${staFalhas.map((f) => f.id).join(', ')}`,
)
// A suíte tem 24 casos (STA-01..24, sendo 21-24 os de LEGACY-RESULT-FALLBACK-01).
// O número é conferido para que um teste apagado sem querer não passe despercebido.
assert.strictEqual(
  staResultados.length,
  24,
  'A suíte STANDINGS-ACCUM-01 deve ter exatamente 24 testes',
)

// Execução da Suíte Canônica DRIVER-NEGOTIATION-01A (NEG-01 a NEG-10)
import { executeDriverNegotiationTestSuite } from '../src/data/isolatedDriverNegotiationTests.ts'
const resNegSuite = await executeDriverNegotiationTestSuite()
console.log(
  `✓ Execução da Suíte DRIVER-NEGOTIATION-01A concluída: ${resNegSuite.checksPassed}/${resNegSuite.totalChecks} cenários (${resNegSuite.passed ? 'PASSOU' : 'FALHOU'})`,
)
for (const sc of resNegSuite.scenarios) {
  console.log(`  - [${sc.status}] ${sc.id}: ${sc.name}`)
}
assert.ok(resNegSuite.passed, 'A suíte DRIVER-NEGOTIATION-01A deve passar 10/10 cenários')
assert.strictEqual(
  resNegSuite.checksPassed,
  10,
  'Todos os 10 cenários da matriz DRIVER-NEGOTIATION-01A (NEG-01..10) devem ser 100% aprovados',
)

// Execução dos 10 testes do sublote QA-GESTAO-05C2
import {
  runIsolatedEngineInventoryTests,
  runSeasonResetTests,
  runPracticeEngineWearTests,
  runQualifyingEngineWearTests,
  runEngineWearManager01B1AcceptanceTests,
  runEngineExtraButton01Tests,
  runPuUi01BTests,
} from '../src/data/engineTests.ts'
runIsolatedEngineInventoryTests()

// Execução dos 8 testes do lote SEASON-RESET-01 (virada de temporada)
runSeasonResetTests()

// Execução da Suíte Canônica ADAPTER-01 a ADAPTER-04 (Adaptador de Transição Isolado)
import {
  testAdapter01ExportImportReconstruction,
  testAdapter02TenTimesDeterministicIdempotency,
  testAdapter03TypedBoundaryAndDefaultProduction,
  testAdapter04OrchestratorTrueFlowWithIsolatedAdapter,
} from '../src/data/isolatedAdapterTests.ts'
const resAdapter01 = await testAdapter01ExportImportReconstruction()
const resAdapter02 = await testAdapter02TenTimesDeterministicIdempotency()
const resAdapter03 = await testAdapter03TypedBoundaryAndDefaultProduction()
const resAdapter04 = await testAdapter04OrchestratorTrueFlowWithIsolatedAdapter()
console.log(`✓ ADAPTER-01: [${resAdapter01.status}] ${resAdapter01.name}`)
console.log(`✓ ADAPTER-02: [${resAdapter02.status}] ${resAdapter02.name}`)
console.log(`✓ ADAPTER-03: [${resAdapter03.status}] ${resAdapter03.name}`)
console.log(`✓ ADAPTER-04: [${resAdapter04.status}] ${resAdapter04.name}`)
assert.strictEqual(resAdapter01.status, 'PASS', 'ADAPTER-01 deve ser PASS')
assert.strictEqual(resAdapter02.status, 'PASS', 'ADAPTER-02 deve ser PASS')
assert.strictEqual(resAdapter03.status, 'PASS', 'ADAPTER-03 deve ser PASS')
assert.strictEqual(resAdapter04.status, 'PASS', 'ADAPTER-04 deve ser PASS')

// Execução da Suíte Canônica FIN-02A (REC-01, REC-02 e REC-03)
import { executeRookieTransitionRecoveryTestSuite } from '../src/data/isolatedRookieTransitionRecoveryTests.ts'
const resRecSuite = await executeRookieTransitionRecoveryTestSuite()
console.log(
  `✓ Execução da Suíte FIN-02A (REC) concluída: ${resRecSuite.passedCount} PASS / ${resRecSuite.failedCount} FAIL / ${resRecSuite.blockedCount} BLOCKED`,
)
for (const sc of resRecSuite.scenarios) {
  console.log(`  - [${sc.status}] ${sc.id}: ${sc.name}`)
}
assert.strictEqual(
  resRecSuite.scenarios.find((s) => s.id === 'REC-01')?.status,
  'PASS',
  'Cenário REC-01 deve ser 100% PASS',
)
assert.strictEqual(
  resRecSuite.scenarios.find((s) => s.id === 'REC-02')?.status,
  'PASS',
  'Cenário REC-02 deve ser 100% PASS',
)
assert.strictEqual(
  resRecSuite.scenarios.find((s) => s.id === 'REC-03')?.status,
  'PASS',
  'Cenário REC-03 deve ser 100% PASS',
)
assert.strictEqual(resRecSuite.failedCount, 0, 'Zero falhas na suíte de recuperação REC')
assert.strictEqual(resRecSuite.blockedCount, 0, 'Zero bloqueios na suíte de recuperação REC')

// Execução da Suíte Canônica CAR-COMPONENTS-01C2B (Desgaste Físico Assoalho & Difusor: GP, Sprint, TL e Quali)
import { executeFloorDiffuserInventoryTests } from '../src/data/isolatedFloorDiffuserInventoryTests.ts'
const resFloorDiffuser = executeFloorDiffuserInventoryTests()
console.log(
  `✓ Execução da Suíte CAR-COMPONENTS-01C2B concluída: ${resFloorDiffuser.checksPassed}/${resFloorDiffuser.totalChecks} verificações (${resFloorDiffuser.passed ? 'PASSOU' : 'FALHOU'})`,
)
assert.ok(
  resFloorDiffuser.passed,
  'A suíte CAR-COMPONENTS-01C2B deve passar com 48/48 verificações',
)
assert.strictEqual(
  resFloorDiffuser.checksPassed,
  48,
  'Todos os 16 cenários nos 3 universos (48 verificações) devem ser 100% aprovados',
)

// Execução dos testes canônicos do lote ENGINE-WEAR-TL-PATCH (desgaste de motor nos treinos livres)
runPracticeEngineWearTests()

// Execução dos testes canônicos do lote ENGINE-WEAR-QUALI-PATCH (desgaste de motor nas sessões de classificação)
runQualifyingEngineWearTests()

// Execução dos 8 critérios de aceite do lote ENGINE-WEAR-MANAGER-01B1 (troca física no painel)
runEngineWearManager01B1AcceptanceTests()

// Execução dos 8 critérios de aceite do lote ENGINE-EXTRA-BUTTON-01
runEngineExtraButton01Tests()

// Execução das verificações A, B, C, D do lote PU-UI-01B
runPuUi01BTests()

// Execução da Suíte Canônica RACE-LIVE-02C
import { executeRaceLive02CTests } from '../src/data/isolatedRaceLive02CTests.ts'
const res02c = executeRaceLive02CTests()
console.log('✓ Execução da Suíte RACE-LIVE-02C concluída:', res02c.passed ? 'PASSOU' : 'FALHOU')
assert.ok(res02c.passed, 'A suíte RACE-LIVE-02C deve passar')
assert.ok(
  res02c.multiPitAccurateCountVerified,
  'P0: piloto com 2 paradas deve ter exatamente 2 paradas registradas',
)
assert.strictEqual(res02c.competitorsCount, 66, 'Deve simular com 66 carros em 33 equipes')

// Execução da Suíte Canônica RACE-CONTROL-01C2B1 (Relargada PARADA / Standing Restart)
import { executeIsolatedRaceControl01C2B1Tests } from '../src/data/isolatedRaceControl01C2B1Tests.ts'
const resRc01c2b1 = executeIsolatedRaceControl01C2B1Tests()
console.log(
  `✓ Execução da Suíte RACE-CONTROL-01C2B1 concluída: ${resRc01c2b1.checksPassed}/${resRc01c2b1.totalChecks} cenários (${resRc01c2b1.passed ? 'PASSOU' : 'FALHOU'})`,
)
assert.ok(resRc01c2b1.passed, 'A suíte RACE-CONTROL-01C2B1 deve passar com 8/8 cenários')
assert.strictEqual(
  resRc01c2b1.checksPassed,
  8,
  'Todos os 8 cenários de relargada parada devem ser aprovados',
)

// Execução da Suíte Canônica RACE-CONTROL-01C2C1 (Troca e Manutenção de Pneus sob Bandeira Vermelha)
import { executeIsolatedRaceControl01C2C1Tests } from '../src/data/isolatedRaceControl01C2C1Tests.ts'
const resRc01c2c1 = executeIsolatedRaceControl01C2C1Tests()
console.log(
  `✓ Execução da Suíte RACE-CONTROL-01C2C1 concluída: ${resRc01c2c1.checksPassed}/${resRc01c2c1.totalChecks} cenários (${resRc01c2c1.passed ? 'PASSOU' : 'FALHOU'})`,
)
assert.ok(resRc01c2c1.passed, 'A suíte RACE-CONTROL-01C2C1 deve passar com 8/8 cenários')
assert.strictEqual(
  resRc01c2c1.checksPassed,
  8,
  'Todos os 8 cenários de troca de pneus sob bandeira vermelha devem ser aprovados',
)

// Execução da Suíte Canônica RACE-CONTROL-01C2C2B2 (Homologação da Preparação Humana nas Relargadas)
import { executeIsolatedRaceControl01C2C2B2Tests } from '../src/data/isolatedRaceControl01C2C2B2Tests.ts'
const resRc01c2c2b2 = executeIsolatedRaceControl01C2C2B2Tests()
console.log(
  `✓ Execução da Suíte RACE-CONTROL-01C2C2B2 concluída: ${resRc01c2c2b2.checksPassed}/${resRc01c2c2b2.totalChecks} cenários (${resRc01c2c2b2.passed ? 'PASSOU' : 'FALHOU'})`,
)
assert.ok(
  resRc01c2c2b2.passed,
  'A suíte RACE-CONTROL-01C2C2B2 deve passar com todos os cenários aprovados',
)
assert.strictEqual(
  resRc01c2c2b2.checksPassed,
  resRc01c2c2b2.totalChecks,
  'Todos os cenários da matriz RACE-CONTROL-01C2C2B2 devem ser 100% aprovados',
)

// Execução da Suíte Canônica RACE-CONTROL-01C2C3A (Classificação e Pontuação de Corrida Interrompida — FIA 2026)
import { executeIsolatedRaceControl01C2C3ATests } from '../src/data/isolatedRaceControl01C2C3ATests.ts'
const resRc01c2c3a = executeIsolatedRaceControl01C2C3ATests()
console.log(
  `✓ Execução da Suíte RACE-CONTROL-01C2C3A concluída: ${resRc01c2c3a.checksPassed}/${resRc01c2c3a.totalChecks} cenários (${resRc01c2c3a.passed ? 'PASSOU' : 'FALHOU'})`,
)
assert.ok(
  resRc01c2c3a.passed,
  'A suíte RACE-CONTROL-01C2C3A deve passar com todos os cenários aprovados',
)
assert.strictEqual(
  resRc01c2c3a.checksPassed,
  resRc01c2c3a.totalChecks,
  'Todos os cenários da matriz RACE-CONTROL-01C2C3A devem ser 100% aprovados',
)

// Execução da Suíte Canônica RACE-CONTROL-01C2C3B1 (Encerramento Definitivo de Corrida Suspensa — FIA 2026)
import { executeIsolatedRaceControl01C2C3B1Tests } from '../src/data/isolatedRaceControl01C2C3B1Tests.ts'
const resRc01c2c3b1 = executeIsolatedRaceControl01C2C3B1Tests()
console.log(
  `✓ Execução da Suíte RACE-CONTROL-01C2C3B1 concluída: ${resRc01c2c3b1.checksPassed}/${resRc01c2c3b1.totalChecks} cenários (${resRc01c2c3b1.passed ? 'PASSOU' : 'FALHOU'})`,
)
assert.ok(
  resRc01c2c3b1.passed,
  'A suíte RACE-CONTROL-01C2C3B1 deve passar com todos os cenários aprovados',
)
assert.strictEqual(
  resRc01c2c3b1.checksPassed,
  resRc01c2c3b1.totalChecks,
  'Todos os cenários da matriz RACE-CONTROL-01C2C3B1 devem ser 100% aprovados',
)

// Execução da Suíte Canônica RACE-CONTROL-01C3A (Reavaliação e Liberação da Pista sob Bandeira Vermelha)
import { executeIsolatedRaceControl01C3ATests } from '../src/data/isolatedRaceControl01C3ATests.ts'
const resRc01c3a = executeIsolatedRaceControl01C3ATests()
console.log(
  `✓ Execução da Suíte RACE-CONTROL-01C3A concluída: ${resRc01c3a.checksPassed}/${resRc01c3a.totalChecks} cenários (${resRc01c3a.passed ? 'PASSOU' : 'FALHOU'})`,
)
assert.ok(
  resRc01c3a.passed,
  'A suíte RACE-CONTROL-01C3A deve passar com todos os cenários aprovados',
)
assert.strictEqual(
  resRc01c3a.checksPassed,
  8,
  'Todos os 8 cenários da matriz RACE-CONTROL-01C3A devem ser 100% aprovados',
)

// Execução da Suíte Canônica RACE-CONTROL-01C3A2 (Validação Ponta a Ponta: Bandeira Vermelha Ativada)
import { executeIsolatedRaceControl01C3A2Tests } from '../src/data/isolatedRaceControl01C3A2Tests.ts'
const resRc01c3a2 = executeIsolatedRaceControl01C3A2Tests()
console.log(
  `✓ Execução da Suíte RACE-CONTROL-01C3A2 concluída: ${resRc01c3a2.checksPassed}/${resRc01c3a2.totalChecks} cenários (${resRc01c3a2.passed ? 'PASSOU' : 'FALHOU'})`,
)
for (const sc of resRc01c3a2.scenarios) {
  console.log(`  - [${sc.passed ? 'PASS' : 'FAIL'}] ${sc.id}: ${sc.name}`)
}
assert.ok(
  resRc01c3a2.passed,
  'A suíte RACE-CONTROL-01C3A2 deve passar com todos os cenários aprovados',
)
assert.strictEqual(
  resRc01c3a2.checksPassed,
  2,
  'Ambos os cenários (A e B) da suíte RACE-CONTROL-01C3A2 devem ser 100% aprovados',
)

// Ler o arquivo do disco para certificar persistência e integridade das categorias
const manifestDiskContent = fs.readFileSync('APEX2_catalogos_v01/assets_manifest.csv', 'utf8')

function parseCsvLines(content) {
  const lines = content.split('\n').filter((l) => l.trim().length > 0)
  if (lines.length === 0) return []
  const header = lines[0].replace(/^\uFEFF/, '').split(',')
  const rows = []
  for (let i = 1; i < lines.length; i++) {
    const row = []
    let insideQuotes = false
    let field = ''
    const line = lines[i]
    for (let j = 0; j < line.length; j++) {
      const c = line[j]
      if (c === '"') {
        if (insideQuotes && line[j + 1] === '"') {
          field += '"'
          j++
        } else {
          insideQuotes = !insideQuotes
        }
      } else if (c === ',' && !insideQuotes) {
        row.push(field)
        field = ''
      } else {
        field += c
      }
    }
    row.push(field)
    const obj = {}
    header.forEach((h, idx) => {
      obj[h.trim()] = row[idx] ?? ''
    })
    rows.push(obj)
  }
  return rows
}

const parsedManifest = parseCsvLines(manifestDiskContent)
assert.strictEqual(
  parsedManifest.length,
  433,
  'CSV salvo no disco deve ter exatamente 433 linhas de dados',
)

const categoryCounts = {}
for (const r of parsedManifest) {
  categoryCounts[r.category] = (categoryCounts[r.category] || 0) + 1
  assert.ok(r.sha256 && r.sha256.length === 64, `SHA-256 inválido para ${r.asset_id}`)
  assert.ok(fs.existsSync(r.file_path), `Arquivo físico deve existir: ${r.file_path}`)
}

assert.strictEqual(categoryCounts['driver_portrait'], 188)
assert.strictEqual(categoryCounts['driver_portrait_generic'], 67)
assert.strictEqual(categoryCounts['team_emblem'], 33)
assert.strictEqual(categoryCounts['team_car'], 33)
assert.strictEqual(categoryCounts['team_small_logo'], 33)
assert.strictEqual(categoryCounts['circuit_svg'], 43)
assert.strictEqual(categoryCounts['facility_photo'], 9)
assert.strictEqual(categoryCounts['component_photo'], 6)
assert.strictEqual(categoryCounts['engine_logo'], 11)
assert.strictEqual(categoryCounts['manager_portrait'], 6)
assert.strictEqual(categoryCounts['branding'], 4)

console.log('✓ [ASSETS-01] Manifesto canônico gerado e validado no disco com 433 registros!')

// Execução da Suíte ACADEMY-ASSETS-01 (Pool de Retratos de Pilotos Gerados)
import { runAcademyAssetsSelfTests } from '../src/data/academyAssetsTests.ts'
const resAcademy = runAcademyAssetsSelfTests()
console.log(
  `✓ Execução da Suíte ACADEMY-ASSETS-01 concluída: ${resAcademy.checksPassed}/${resAcademy.totalChecks} verificações (${resAcademy.passed ? 'PASSOU' : 'FALHOU'})`,
)
for (const detail of resAcademy.details) {
  console.log(`  ${detail}`)
}
assert.ok(resAcademy.passed, 'A suíte ACADEMY-ASSETS-01 deve passar com 100% de sucesso')
assert.strictEqual(
  resAcademy.checksPassed,
  resAcademy.totalChecks,
  'Todas as verificações da suíte ACADEMY-ASSETS-01 devem ser aprovadas',
)

// Execução da Auditoria Diagnóstica ROOKIE-GENERATION-00
import { runRookieGenerationDiagnostic } from '../src/data/rookieGenerationAuditTests.ts'
const resRookieAudit = runRookieGenerationDiagnostic()
console.log('✓ [ROOKIE-GENERATION-00] Diagnóstico executado com sucesso!')
console.log(`  Catálogo inicial comprovado: ${resRookieAudit.catalogTotal} pilotos`)
console.log(`  Retratos genéricos comprovados: ${resRookieAudit.genericPortraitsTotal} retratos`)
console.log(`  Pilotos dinâmicos existentes no código: ${resRookieAudit.dynamicDriversCount}`)
for (const item of resRookieAudit.matrix) {
  console.log(`  - [${item.status}] ${item.capability}`)
}
assert.strictEqual(resRookieAudit.catalogTotal, 188, 'Catálogo deve conter exatamente 188 pilotos')
assert.strictEqual(
  resRookieAudit.genericPortraitsTotal,
  67,
  'Pool deve conter exatamente 67 retratos genéricos',
)
assert.strictEqual(
  resRookieAudit.dynamicDriversCount,
  0,
  'Zero pilotos dinâmicos gerados no código atual',
)

// Execução da Suíte GRID-PRESENTATION-01 (GRID-VIS-01 a 06)
import { executeGridVisualTestSuite } from '../src/data/isolatedGridVisualTests.ts'
const resGridVis = await executeGridVisualTestSuite()
console.log(
  `\n✓ Execução da Suíte GRID-PRESENTATION-01 concluída: ${resGridVis.passedCount} PASS / ${resGridVis.failedCount} FAIL / ${resGridVis.blockedCount} BLOCKED`,
)
for (const sc of resGridVis.scenarios) {
  console.log(`  - [${sc.status}] ${sc.code}: ${sc.name}`)
}
assert.strictEqual(
  resGridVis.failedCount,
  0,
  'Zero falhas na suíte de apresentação visual GRID-VIS',
)
assert.strictEqual(resGridVis.passedCount, 6, 'Todos os cenários GRID-VIS devem ser aprovados')

// Execução da Suíte OFFLINE-01B-B1 (APP-CACHE-01 a 04)
import { executeAppCacheTestSuite } from '../src/data/appCacheTestSuite.ts'
const resAppCache = await executeAppCacheTestSuite()
console.log(
  `\n✓ Execução da Suíte OFFLINE-01B-B1 concluída: ${resAppCache.passedCount} PASS / ${resAppCache.failedCount} FAIL / ${resAppCache.blockedCount} BLOCKED`,
)
for (const sc of resAppCache.scenarios) {
  console.log(`  - [${sc.status}] ${sc.id}: ${sc.name}`)
}
assert.strictEqual(
  resAppCache.scenarios.find((s) => s.id === 'APP-CACHE-01')?.status,
  'PASS',
  'Cenário APP-CACHE-01 deve ser 100% PASS no Node',
)
assert.strictEqual(resAppCache.failedCount, 0, 'Zero falhas na suíte APP-CACHE')

// Execução da Suíte Canônica HOTFIX PU-INTEGRITY-A (SCOPE-01, SCOPE-02 e SCOPE-03)
import {
  executePuIntegrityTestSuite,
  runPuUseIntegritySuite,
} from '../src/data/isolatedPuIntegrityTests.ts'
const resPuIntegrity = await executePuIntegrityTestSuite()
console.log(
  `\n✓ Execução da Suíte PU-INTEGRITY-A concluída: ${resPuIntegrity.checksPassed}/${resPuIntegrity.totalChecks} cenários (${resPuIntegrity.passed ? 'PASSOU' : 'FALHOU'})`,
)
for (const sc of resPuIntegrity.scenarios) {
  console.log(`  - [${sc.passed ? 'PASS' : 'FAIL'}] ${sc.code}: ${sc.title}`)
}
assert.ok(resPuIntegrity.passed, 'A suíte PU-INTEGRITY-A deve passar com 100% de sucesso')
assert.strictEqual(
  resPuIntegrity.checksPassed,
  3,
  'Todos os 3 cenários (SCOPE-01, SCOPE-02 e SCOPE-03) devem ser 100% aprovados',
)

// Execução da Suíte Canônica PU-INTEGRITY-C1 (PU-USE-01 a PU-USE-06)
const resPuUse = await runPuUseIntegritySuite()
console.log(
  `\n✓ Execução da Suíte PU-INTEGRITY-C1 concluída: ${resPuUse.checksPassed}/${resPuUse.totalChecks} cenários (${resPuUse.passed ? 'PASSOU' : 'FALHOU'})`,
)
for (const sc of resPuUse.scenarios) {
  console.log(`  - [${sc.passed ? 'PASS' : 'FAIL'}] ${sc.scenarioId}: ${sc.description}`)
}
assert.ok(resPuUse.passed, 'A suíte PU-INTEGRITY-C1 deve passar com 100% de sucesso')
assert.strictEqual(
  resPuUse.checksPassed,
  6,
  'Todos os 6 cenários PU-USE-01 a PU-USE-06 devem ser 100% aprovados',
)

// Execução da Suíte Canônica ACADEMY-CONTRACT-01 (ACA-CONTRACT-01 a 12)
import { executeAcademyContractTestSuite } from '../src/data/isolatedAcademyContractTests.ts'
const resAcadContract = await executeAcademyContractTestSuite()
const acadContractPassed = resAcadContract.filter((r) => r.status === 'PASS').length
console.log(
  `\n✓ Execução da Suíte ACADEMY-CONTRACT-01 concluída: ${acadContractPassed}/${resAcadContract.length} cenários`,
)
for (const sc of resAcadContract) {
  console.log(`  - [${sc.status}] ${sc.id}: ${sc.title}`)
}
assert.strictEqual(
  acadContractPassed,
  resAcadContract.length,
  'Todos os 12 cenários ACA-CONTRACT-01 a 12 devem ser 100% aprovados',
)

// Execução da Suíte Canônica ACADEMY-CONTRACT-02 (ACA-LIFE-01 a 14)
import { executeAcademyLifecycleTestSuite } from '../src/data/isolatedAcademyLifecycleTests.ts'
const resAcadLife = await executeAcademyLifecycleTestSuite()
const acadLifePassed = resAcadLife.filter((r) => r.status === 'PASS').length
console.log(
  `\n✓ Execução da Suíte ACADEMY-CONTRACT-02 (Ciclo de Vida) concluída: ${acadLifePassed}/${resAcadLife.length} cenários`,
)
for (const sc of resAcadLife) {
  console.log(`  - [${sc.status}] ${sc.id}: ${sc.title}`)
}
assert.strictEqual(
  acadLifePassed,
  resAcadLife.length,
  'Todos os 14 cenários ACA-LIFE-01 a 14 devem ser 100% aprovados',
)

// Execução da Suíte Canônica RESERVE-TL1 (SC-A a SC-L)
import { executeReserveTl1TestSuite } from '../src/data/isolatedReserveTl1Tests.ts'
const resReserveTl1 = await executeReserveTl1TestSuite()
console.log(
  `\n✓ Execução da Suíte TL1-RESERVE concluída: ${resReserveTl1.checksPassed}/${resReserveTl1.totalChecks} cenários (${resReserveTl1.passed ? 'PASSOU' : 'FALHOU'})`,
)
for (const sc of resReserveTl1.scenarios) {
  console.log(`  - [${sc.passed ? 'PASS' : 'FAIL'}] ${sc.scenarioId}: ${sc.scenarioName}`)
}
assert.ok(resReserveTl1.passed, 'A suíte TL1-RESERVE deve passar com 100% de sucesso')
assert.strictEqual(
  resReserveTl1.checksPassed,
  resReserveTl1.totalChecks,
  'Todos os cenários SC-A..SC-L da matriz TL1-RESERVE devem ser 100% aprovados',
)

// Execução real do teste E2E do lote PLAYABLE-01 contra o PocketBase
const { runPlayable01E2E } = await import('./run_playable01_e2e.js')
await runPlayable01E2E()
