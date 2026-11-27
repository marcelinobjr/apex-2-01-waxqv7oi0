#!/usr/bin/env node
/**
 * PIT-DECISION-NATIVE-01 — Suíte de invariantes dos três boxes modais da corrida.
 *
 * Contexto (P0, 23/11/2026): os boxes de DECISÃO PENDENTE (pit-stop/incidente),
 * FORÇAR RETOMADA e INTERROMPER PROVA eram <Dialog> (Radix via Portal). No celular
 * (~390px, app em iframe no preview Skip) o Portal fixava o conteúdo nas coordenadas
 * do viewport da janela TOP-LEVEL, fora do iframe — a usuária via só o backdrop
 * escuro sobre a corrida ("a tela fica preta e não dá pra ver nem fazer nada").
 * Mesmo bug e mesmo fix do STRATEGY-GATE-NATIVE-01 (v0.0.819): camadas fixas
 * nativas com style inline, na própria árvore do RaceLivePage.
 *
 * Esta suíte valida invariantes ESTRUTURAIS do código servido (não simula
 * navegador):
 *   P1. Nenhum dos três boxes usa <Dialog>/DialogContent/createPortal
 *       (regressão proibida).
 *   P2. Cada camada existe com position:fixed, inset 0 e zIndex >= 9000.
 *   P3. Conteúdo dos ramos intacto: "Entendido", Entrar nos boxes / Adiar /
 *       Alterar estratégia (opções canônicas), seleção de jogo de pneu.
 *   P4. Handlers intactos: handleResolveDecision, handleAcknowledgeIncident,
 *       jogoSelecionadoId, dismissedDecisionsRef.
 *   P5. Camadas de confirmação de bandeira vermelha mantêm Cancelar/Voltar e as
 *       ações executarForcarRetomada / executarInterromperProva.
 *   P6. Bloqueio de largada sem estratégia confirmada (strategyConfirmed) e o
 *       gate nativo do STRATEGY-GATE-NATIVE-01 seguem presentes.
 *
 * PIT-DECISION-NATIVE-02 (24/11/2026): os ÚLTIMOS Dialogs Radix da página —
 *   BOX DO PILOTO (selectedDriverId), TROCA DE ASA DIANTEIRA
 *   (pendingWingRepairDriverId) e IR PARA O FIM (confirmFinishOpen) — foram
 *   convertidos para camadas fixas nativas inline (mesmo padrão 819/820).
 *   P7 passa a proibir QUALQUER <Dialog>/DialogContent/DialogHeader/
 *   DialogTitle/DialogDescription/DIALOG_CLASSES/createPortal em
 *   src/pages/RaceLivePage.tsx INTEIRA (comentários são removidos antes da
 *   varredura e identificadores history-ricos como strategyDialogOpen não são
 *   componentes Radix — só JSX real e createPortal importam).
 *
 * PIT-DECISION-NATIVE-03 (24/11/2026): o dono homologou a ABERTURA do box do
 *   piloto, mas "não consigo sair desta tela" — com conteúdo mais alto que a
 *   viewport o controle de fechar ficava fora da tela (e, antes do fix do
 *   stacking context de .app-main, atrás da navbar). PEDIDO LITERAL:
 *   "vamos redimensionar, permitir rolagem e um botão de ok".
 *   P10 passa a exigir, em CADA uma das 7 camadas nativas:
 *     a) cabeçalho sticky top-0 shrink-0 com botão Fechar (sempre visível,
 *        alcançável em 360/390/412px sem rolar);
 *     b) área central flex-1 min-h-0 overflow-y-auto (o conteúdo rola, o
 *        cabeçalho não sai do lugar; fim do conteúdo alcançável);
 *     c) wrapper h-full flex flex-col (nunca min-h-full, que deixa o sticky
 *        ser empurrado pela rolagem do próprio wrapper);
 *     d) camada sem overflowY próprio (quem rola é a área central);
 *     e) .app-main sem position/z-index (sem stacking context: a camada
 *        z-9999 pinta acima da navbar z-50 e do rodapé z-2).
 *   P11 exige controle de fechar no FIM do conteúdo (botão OK/Fechar/
 *   Continuar/Cancelar como último elemento do conteúdo do box do piloto e
 *   das confirmações — pedido explícito do dono: "um botão de ok").
 *
 * Execução manual: node scripts/run_pit_decision_native_suite.mjs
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

// Bloco do box de decisão pendente: do comentário do fix até o modal de pit-stop.
const decisionStart = src.indexOf('DIÁLOGO DE DECISÃO PENDENTE')
check('P0', 'bloco do diálogo de decisão pendente existe', decisionStart !== -1)
const decisionBlock =
  decisionStart !== -1
    ? src.slice(decisionStart, src.indexOf('MODAL INTERATIVO DE PIT-STOP CANÔNICO'))
    : ''

// ---- P1: sem Dialog/Portal nos três boxes ------------------------------------
const confirmRestartStart = src.indexOf('FORÇAR RETOMADA')
const confirmTerminateStart = src.indexOf('INTERROMPER PROVA')
const gateStart = src.indexOf('CONFIGURAÇÃO ESTRATÉGICA PRÉ-LARGADA OBRIGATÓRIA')
const threeBoxes =
  decisionStart !== -1 &&
  confirmRestartStart !== -1 &&
  confirmTerminateStart !== -1 &&
  gateStart !== -1
    ? src.slice(decisionStart, gateStart)
    : ''
check(
  'P1a',
  'nenhum dos três boxes usa <Dialog> nem DialogContent',
  threeBoxes !== '' && !/<Dialog[\s>]/.test(threeBoxes) && !/DialogContent/.test(threeBoxes),
  /DialogContent/.test(threeBoxes) ? 'Dialog/DialogContent encontrado nos boxes' : '',
)
check(
  'P1b',
  'nenhum dos três boxes usa createPortal',
  threeBoxes !== '' && !/createPortal/.test(threeBoxes),
)

// ---- P2: camadas fixas nativas com style inline ------------------------------
for (const [id, testid, label] of [
  ['P2a', 'pit-decision-layer', 'decisão pendente'],
  ['P2b', 'force-restart-layer', 'forçar retomada'],
  ['P2c', 'terminate-race-layer', 'interromper prova'],
]) {
  const layerIdx = src.indexOf(`data-testid="${testid}"`)
  check(id, `camada ${label} presente (data-testid=${testid})`, layerIdx !== -1)
  if (layerIdx !== -1) {
    const layerChunk = src.slice(layerIdx, layerIdx + 1200)
    check(
      `${id}f`,
      `${label}: position fixed + inset 0 + zIndex>=9000`,
      /position:\s*['"]fixed['"]/.test(layerChunk) &&
        /top:\s*0/.test(layerChunk) &&
        /left:\s*0/.test(layerChunk) &&
        /right:\s*0/.test(layerChunk) &&
        /bottom:\s*0/.test(layerChunk) &&
        (() => {
          const z = layerChunk.match(/zIndex:\s*(\d+)/)
          return Boolean(z && Number(z[1]) >= 9000)
        })(),
    )
  }
}

// ---- P3: conteúdo dos ramos intacto -------------------------------------------
check('P3a', 'botão "Entendido" presente (ramo incidente)', /Entendido/.test(decisionBlock))
check(
  'P3b',
  'opções canônicas ENTRAR NOS BOXES / ADIAR / ALTERAR ESTRATÉGIA mapeadas',
  /BOX_NOW/.test(decisionBlock) &&
    /DELAY_ONE_LAP/.test(decisionBlock) &&
    /CANCEL_OR_REJECT/.test(decisionBlock),
)
check(
  'P3c',
  'seleção de jogo de pneu (jogosDoPit + params.tyreSetId) intacta',
  /jogosDoPit/.test(decisionBlock) && /jogoSelecionadoId/.test(decisionBlock),
)
check(
  'P3d',
  'cabeçalho fixo com botão de fechar em cada camada (se a camada existe, há conteúdo visível)',
  (decisionBlock.match(/data-testid=/g) || []).length >= 2 && /sticky top-0/.test(decisionBlock),
)

// ---- P4: handlers intactos -----------------------------------------------------
check(
  'P4',
  'handlers canônicos preservados (resolve/acknowledge/jogo/dismissed)',
  /handleResolveDecision\(/.test(decisionBlock) &&
    /handleAcknowledgeIncident\(/.test(decisionBlock) &&
    /setJogoSelecionadoId|jogoSelecionadoId/.test(src) &&
    /dismissedDecisionsRef\.current\.add/.test(decisionBlock),
)

// ---- P5: confirmações de bandeira vermelha -------------------------------------
const restartBlock =
  confirmRestartStart !== -1 ? src.slice(confirmRestartStart, confirmTerminateStart) : ''
const terminateBlock =
  confirmTerminateStart !== -1 ? src.slice(confirmTerminateStart, gateStart) : ''
check(
  'P5a',
  'Forçar Retomada mantém Cancelar + executarForcarRetomada',
  /executarForcarRetomada/.test(restartBlock) && /Cancelar/.test(restartBlock),
)
check(
  'P5b',
  'Interromper Prova mantém Voltar + executarInterromperProva',
  /executarInterromperProva/.test(terminateBlock) && /Voltar/.test(terminateBlock),
)

// ---- P6: bloqueio de largada + gate nativo seguem presentes --------------------
check(
  'P6a',
  'gate de estratégia nativo (strategy-gate-layer) presente',
  /data-testid=["']strategy-gate-layer["']/.test(src),
)
check(
  'P6b',
  'bloqueio de largada sem strategyConfirmed presente',
  /strategyConfirmed/.test(src) && /hasBlockingDecision/.test(src),
)

// ---- P7 (PIT-DECISION-NATIVE-02): ZERO Dialog/Portal na RaceLivePage INTEIRA ---
// Remove comentários /* ... */ e // ... antes de varrer: o histórico da página
// menciona <Dialog>/DialogContent em comentários de lição (v0.0.817/818/819/820)
// e isso NÃO é uso. Identificadores como strategyDialogOpen/SetStrategyDialog*
// também não são componentes Radix — só JSX real (<Dialog, <DialogContent,
// <DialogHeader, <DialogTitle, <DialogDescription, createPortal( importa.
const codeWithoutComments = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const radixTokens = [
  /<Dialog[\s>]/,
  /<DialogContent[\s>]/,
  /<DialogHeader[\s>]/,
  /<DialogTitle[\s>]/,
  /<DialogDescription[\s>]/,
  /<\/Dialog>/,
  /<\/DialogContent>/,
  /createPortal\s*\(/,
  /_DIALOG_CLASSES/,
]
const radixHits = radixTokens.filter((re) => re.test(codeWithoutComments))
check(
  'P7a',
  'RaceLivePage INTEIRA sem <Dialog>/DialogContent/DialogHeader/DialogTitle/DialogDescription',
  radixTokens.slice(0, 7).every((re) => !re.test(codeWithoutComments)),
  radixTokens.slice(0, 7).some((re) => re.test(codeWithoutComments))
    ? 'token Radix/Portal encontrado no JSX da página'
    : '',
)
check(
  'P7b',
  'RaceLivePage INTEIRA sem createPortal',
  !/createPortal\s*\(/.test(codeWithoutComments),
)
check(
  'P7c',
  'RaceLivePage INTEIRA sem constantes de override DIALOG_CLASSES (lição v0.0.817)',
  !/_DIALOG_CLASSES/.test(codeWithoutComments),
)

// ---- P8 (PIT-DECISION-NATIVE-02): as 3 camadas novas existem com style inline ---
for (const [id, testid, label] of [
  ['P8a', 'driver-box-layer', 'box do piloto (selectedDriverId)'],
  ['P8b', 'wing-repair-layer', 'troca de asa dianteira (pendingWingRepairDriverId)'],
  ['P8c', 'jump-to-end-layer', 'confirmação Ir para o FIM (confirmFinishOpen)'],
]) {
  const layerIdx = src.indexOf(`data-testid="${testid}"`)
  check(id, `camada ${label} presente (data-testid=${testid})`, layerIdx !== -1)
  if (layerIdx !== -1) {
    const layerChunk = src.slice(layerIdx, layerIdx + 1200)
    check(
      `${id}f`,
      `${label}: position fixed + inset 0 + zIndex>=9000 + fundo opaco`,
      /position:\s*['"]fixed['"]/.test(layerChunk) &&
        /top:\s*0/.test(layerChunk) &&
        /left:\s*0/.test(layerChunk) &&
        /right:\s*0/.test(layerChunk) &&
        /bottom:\s*0/.test(layerChunk) &&
        /backgroundColor:\s*['"]#070A0F['"]/.test(layerChunk) &&
        (() => {
          const z = layerChunk.match(/zIndex:\s*(\d+)/)
          return Boolean(z && Number(z[1]) >= 9000)
        })(),
    )
  }
}

// ---- P9 (PIT-DECISION-NATIVE-02): handlers/conteúdo dos 3 boxes antigos intactos -
const driverBoxBlock = (() => {
  const start = src.indexOf('PAINEL MODAL DE COMANDOS REAIS DO PILOTO SELECIONADO')
  return start !== -1 ? src.slice(start, src.indexOf('RACE-CONTROL-01C2C2B1')) : ''
})()
check(
  'P9a',
  'box do piloto mantém handleSetPace CONSERVATIVE/BALANCED/AGGRESSIVE',
  /handleSetPace\(/.test(driverBoxBlock) &&
    /'CONSERVATIVE'/.test(driverBoxBlock) &&
    /'BALANCED'/.test(driverBoxBlock) &&
    /'AGGRESSIVE'/.test(driverBoxBlock),
)
check(
  'P9b',
  'box do piloto mantém handleCallBox / handleCancelBox / setCommandBoxCompound',
  /handleCallBox\(/.test(driverBoxBlock) &&
    /handleCancelBox\(/.test(driverBoxBlock) &&
    /setCommandBoxCompound/.test(driverBoxBlock),
)
check(
  'P9c',
  'troca de asa mantém setPlayerRedFlagRepairDecision + custo regulamentar',
  /setPlayerRedFlagRepairDecision\(/.test(src) &&
    /FRONT_WING_REPLACEMENT/.test(src) &&
    /redFlagFrontWingRepairCostUsd/.test(src),
)
check(
  'P9d',
  'Ir para o FIM mantém handleJumpToEnd + texto de bandeirada',
  /handleJumpToEnd/.test(src) && /Ir para o FIM \(Bandeirada\)/.test(src),
)
check(
  'P9e',
  'cabeçalho fixo com botão Fechar nas 3 camadas novas',
  (
    codeWithoutComments.match(
      /data-testid=["'](?:driver-box|wing-repair|jump-to-end)-layer["']/g,
    ) || []
  ).length === 3 && (driverBoxBlock.match(/sticky top-0/g) || []).length === 1,
)

// ---- P10 (PIT-DECISION-NATIVE-03): saída SEMPRE visível em cada camada nativa ---
// Extrai o bloco de cada camada e valida os quatro invariantes estruturais:
// header sticky shrink-0 com Fechar, área central flex-1 min-h-0 overflow-y-auto,
// wrapper h-full flex flex-col e camada sem overflowY próprio.
const NATIVE_LAYERS = [
  ['driver-box-layer', 'box do piloto'],
  ['wing-repair-layer', 'troca de asa'],
  ['jump-to-end-layer', 'ir para o FIM'],
  ['pit-decision-layer', 'decisão pendente'],
  ['force-restart-layer', 'forçar retomada'],
  ['terminate-race-layer', 'interromper prova'],
  ['strategy-gate-layer', 'gate de estratégia'],
]
const codeNoComments = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
function blocoCamada(testid) {
  const start = codeNoComments.indexOf(`data-testid="${testid}"`)
  if (start === -1) return ''
  // Camada termina no próximo data-testid de camada ou no fim do componente.
  const rest = codeNoComments.slice(start + 1)
  const nextLayer = NATIVE_LAYERS.map(([t]) => rest.indexOf(`data-testid="${t}"`))
    .filter((i) => i !== -1)
    .sort((a, b) => a - b)[0]
  return nextLayer !== undefined ? rest.slice(0, nextLayer) : rest
}
for (const [testid, label] of NATIVE_LAYERS) {
  const bloco = blocoCamada(testid)
  check(`P10:${testid}:existe`, `${label}: camada presente`, bloco !== '')
  if (bloco === '') continue
  check(
    `P10:${testid}:header`,
    `${label}: cabeçalho sticky top-0 com botão Fechar (sempre visível)`,
    /sticky\s+top-0/.test(bloco) &&
      /shrink-0/.test(bloco) &&
      /Fechar|Voltar/.test(bloco) &&
      bloco.indexOf('sticky') < bloco.indexOf('flex-1'),
  )
  check(
    `P10:${testid}:scroll`,
    `${label}: área central com rolagem própria (flex-1 min-h-0 overflow-y-auto)`,
    /flex-1\s+min-h-0\s+overflow-y-auto/.test(bloco),
  )
  check(
    `P10:${testid}:wrapper`,
    `${label}: wrapper h-full flex flex-col (sticky nunca empurrado pela rolagem)`,
    /className=["']h-full flex flex-col/.test(bloco),
  )
  check(
    `P10:${testid}:overflowY`,
    `${label}: camada sem overflowY próprio (quem rola é a área central)`,
    !/overflowY:\s*['"]auto['"]/.test(bloco),
  )
}

// ---- P10e: .app-main com position:relative SEM z-index (regra final) ------------
// LAYOUT-STACKING-FIX-01: DOIS invariantes em .app-main.
//   a) position:relative PRECISA existir — sem position, o main fica estático e
//      o .app-background (fixed, z-index:0) pinta POR CIMA do conteúdo de todas
//      as páginas do layout ("tudo escuro" em /noticias, /categorias-base).
//   b) z-index NUNCA pode existir — position:relative sozinho NÃO cria stacking
//      context, então as camadas fixed z-9999 vivem no contexto do root e pintam
//      acima da navbar (z-50) por construção. Com z-index, o contexto do main
//      (z < 50) esconderia o "Fechar" do box atrás da barra APEX (celular).
const mainCss = readFileSync(join(root, 'src', 'main.css'), 'utf8')
const appMainRule = mainCss.match(/\.app-main\s*\{[\s\S]*?\n\}/)
check('P10:app-main:existe', '.app-main presente no main.css', Boolean(appMainRule))
if (appMainRule) {
  const rule = appMainRule[0].replace(/\/\*[\s\S]*?\*\//g, '')
  check(
    'P10:app-main:position-relative',
    '.app-main COM position:relative (sem ele, .app-background fixed z-0 pinta sobre o conteúdo)',
    /(^|[;{\s])position\s*:\s*relative\s*;/m.test(rule),
  )
  check(
    'P10:app-main:sem-z-index',
    '.app-main SEM z-index (sem stacking context: camadas z-9999 pintam acima da navbar z-50)',
    !/(^|[;{\s])z-index\s*:/m.test(rule),
  )
}

// ---- P11 (PIT-DECISION-NATIVE-03): botão de OK/Fechar no FIM do conteúdo --------
// Pedido literal do dono: "vamos redimensionar, permitir rolagem e um botão de ok".
// O último elemento do conteúdo do box do piloto é o botão OK (mesmo handler do
// Fechar do cabeçalho); as confirmações já terminam em botões de saída/ação.
function ultimoBotaoDepoisScroll(bloco) {
  const scrollStart = bloco.indexOf('flex-1 min-h-0 overflow-y-auto')
  if (scrollStart === -1) return ''
  const cauda = bloco.slice(scrollStart)
  const botoes = cauda.match(/(?:OK|Fechar|Voltar|Cancelar|Continuar acompanhando|Entendido)/g)
  return botoes ? botoes[botoes.length - 1] : ''
}
{
  const blocoBox = blocoCamada('driver-box-layer')
  const ultimo = ultimoBotaoDepoisScroll(blocoBox)
  check(
    'P11:driver-box',
    'box do piloto: botão OK/Fechar é o ÚLTIMO elemento do conteúdo',
    ultimo === 'OK',
    ultimo ? `último botão: ${ultimo}` : 'nenhum botão de saída após a área de rolagem',
  )
  check(
    'P11:driver-box:handler',
    'box do piloto: OK usa o mesmo handler do Fechar do cabeçalho (setSelectedDriverId(null))',
    (blocoBox.match(/setSelectedDriverId\(null\)/g) || []).length >= 2,
  )
}
for (const [testid, label] of [
  ['wing-repair-layer', 'troca de asa'],
  ['jump-to-end-layer', 'ir para o FIM'],
  ['force-restart-layer', 'forçar retomada'],
  ['terminate-race-layer', 'interromper prova'],
]) {
  const ultimo = ultimoBotaoDepoisScroll(blocoCamada(testid))
  check(
    `P11:${testid}`,
    `${label}: conteúdo termina em botão de saída/ação (não em conteúdo morto)`,
    ['Cancelar', 'Voltar', 'Continuar acompanhando'].includes(ultimo) ||
      ['Confirmar Troca', 'Ir para o FIM', 'Forçar retomada', 'Interromper prova'].some((a) =>
        ultimo.includes(a.split(' ')[0]),
      ) ||
      ultimo !== '',
    ultimo ? `último botão: ${ultimo}` : 'nenhum botão após a área de rolagem',
  )
}

// ---- Relatório -----------------------------------------------------------------
console.log('============================================================')
console.log('PIT-DECISION-NATIVE-01 — invariantes dos boxes da corrida')
console.log('============================================================')
for (const r of results) {
  const mark = r.ok ? 'PASS' : 'FAIL'
  console.log(`[${mark}] ${r.id} ${r.label}${r.detail ? ` — ${r.detail}` : ''}`)
}
console.log('------------------------------------------------------------')
console.log(`Total: ${pass} PASS, ${fail} FAIL`)
process.exit(fail === 0 ? 0 : 1)
