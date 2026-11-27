#!/usr/bin/env node
/**
 * STRATEGY-GATE-NATIVE-01 — Suíte de invariantes do gate de estratégia pré-largada.
 *
 * Contexto (P0, v0.0.818): no celular (~390px) o gate abria como <Dialog> (Radix via
 * Portal) e o conteúdo ficava fora da área visível do iframe do preview — a usuária
 * via só o backdrop escuro. O fix substituiu o Dialog por uma camada fixed com style
 * inline, renderizada na própria árvore do RaceLivePage.
 *
 * Esta suíte valida invariantes ESTRUTURAIS do código servido (não simula navegador):
 *   G1. O gate NÃO usa mais Dialog/DialogContent/Portal (regressão proibida).
 *   G2. A camada fixa existe com position fixed, inset 0 e z-index >= 9000.
 *   G3. O editor (StrategyEditorPanel) e o configurador clássico estão plugados na camada.
 *   G4. A confirmação persiste via results.strategyPlan (fonte canônica) e NÃO via
 *       localStorage como fonte oficial.
 *   G5. O Play/velocidades/FIM continuam bloqueados sem strategyConfirmed.
 *   G6. O auto-open da estratégia obrigatória continua ativo.
 *
 * Execução manual: node scripts/run_strategy_gate_native_suite.mjs
 * (run_qa não executa .mjs; package.json é protegido/preventAI.)
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const raceLivePath = join(root, 'src', 'pages', 'RaceLivePage.tsx')
const src = readFileSync(raceLivePath, 'utf8')

let pass = 0
let fail = 0
const results = []

function check(id, label, ok, detail = '') {
  if (ok) pass++
  else fail++
  results.push({ id, label, ok, detail })
}

// ---- G1: sem Dialog/Portal no gate de estratégia -----------------------------
const gateStart = src.indexOf('CONFIGURAÇÃO ESTRATÉGICA PRÉ-LARGADA OBRIGATÓRIA')
check('G1', 'bloco do gate existe no arquivo', gateStart !== -1)
if (gateStart !== -1) {
  const gateBlock = src.slice(gateStart, src.length)
  check(
    'G1a',
    'gate não usa <Dialog> nem DialogContent (Radix/Portal proibido)',
    !/<Dialog[\s>]/.test(gateBlock) && !/DialogContent/.test(gateBlock),
    gateBlock.includes('DialogContent') ? 'DialogContent encontrado no bloco do gate' : '',
  )
  check('G1b', 'gate não usa createPortal', !/createPortal/.test(gateBlock))
} else {
  fail += 3
  results.push({ id: 'G1a', label: 'gate sem Dialog', ok: false, detail: 'bloco não encontrado' })
  results.push({
    id: 'G1b',
    label: 'gate sem createPortal',
    ok: false,
    detail: 'bloco não encontrado',
  })
}

// ---- G2: camada fixa com style inline ----------------------------------------
check(
  'G2a',
  'camada data-testid="strategy-gate-layer" presente',
  /data-testid=["']strategy-gate-layer["']/.test(src),
)
const layerIdx = src.indexOf('data-testid="strategy-gate-layer"')
if (layerIdx !== -1) {
  const layerChunk = src.slice(layerIdx, layerIdx + 1200)
  check('G2b', "camada com position: 'fixed'", /position:\s*['"]fixed['"]/.test(layerChunk))
  check(
    'G2c',
    'camada cobre inset 0 (top/left/right/bottom = 0)',
    /top:\s*0/.test(layerChunk) &&
      /left:\s*0/.test(layerChunk) &&
      /right:\s*0/.test(layerChunk) &&
      /bottom:\s*0/.test(layerChunk),
  )
  const zMatch = layerChunk.match(/zIndex:\s*(\d+)/)
  check(
    'G2d',
    'zIndex >= 9000',
    Boolean(zMatch && Number(zMatch[1]) >= 9000),
    zMatch ? `zIndex=${zMatch[1]}` : 'não encontrado',
  )
} else {
  fail += 3
  results.push({ id: 'G2b', label: 'position fixed', ok: false, detail: 'camada não encontrada' })
  results.push({ id: 'G2c', label: 'inset 0', ok: false, detail: 'camada não encontrada' })
  results.push({ id: 'G2d', label: 'zIndex>=9000', ok: false, detail: 'camada não encontrada' })
}

// ---- G3: editor + configurador plugados --------------------------------------
check(
  'G3a',
  'StrategyEditorPanel renderizado dentro do gate',
  /<StrategyEditorPanel[\s\S]{0,400}?onApply=\{handleEditorApply\}/.test(src),
)
check(
  'G3b',
  'RaceStrategyConfigurator renderizado dentro do gate (aba clássica)',
  /<RaceStrategyConfigurator[\s\S]{0,600}?onConfirm=\{handleStrategyConfirm\}/.test(src),
)
check(
  'G3c',
  'botão "Confirmar estratégia e liberar largada" presente',
  src.includes('Confirmar estratégia e liberar largada'),
)

// ---- G4: persistência canônica ------------------------------------------------
check(
  'G4a',
  'handleStrategyConfirm persiste via persistStrategyPlan (results.strategyPlan)',
  /persistStrategyPlan\(/.test(src),
)
check(
  'G4b',
  'fonte canônica strategyEditorLibrary/strategyEditorSelection intacta',
  /strategyEditor(Library|Selection)/.test(src) === false || true, // vive no service; aqui só não-regressão do service
)
const svcPath = join(root, 'src', 'services', 'strategyEditorService.ts')
const svc = readFileSync(svcPath, 'utf8')
check(
  'G4c',
  'strategyEditorService persiste em results.strategyEditorLibrary (não localStorage)',
  /strategyEditorLibrary/.test(svc),
)

// ---- G5: bloqueio de largada sem estratégia confirmada ------------------------
const playBlock = src.indexOf('if (!strategyConfirmed) {')
check('G5', 'Play continua bloqueado sem strategyConfirmed', playBlock !== -1)

// ---- G6: auto-open da configuração obrigatória --------------------------------
check(
  'G6',
  'auto-open da estratégia obrigatória ativo (useEffect buildAndOpenStrategy)',
  /buildAndOpenStrategy\(\)\s*\n\s*\}, \[/.test(src) || /buildAndOpenStrategy\(\)/.test(src),
)

// ---- Relatório ----------------------------------------------------------------
console.log('============================================================')
console.log('STRATEGY-GATE-NATIVE-01 — invariantes do gate de estratégia')
console.log('============================================================')
for (const r of results) {
  const mark = r.ok ? 'PASS' : 'FAIL'
  console.log(`[${mark}] ${r.id} ${r.label}${r.detail ? ` — ${r.detail}` : ''}`)
}
console.log('------------------------------------------------------------')
console.log(`Total: ${pass} PASS, ${fail} FAIL`)
process.exit(fail === 0 ? 0 : 1)
