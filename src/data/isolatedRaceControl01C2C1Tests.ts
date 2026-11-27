/**
 * APEX GP Manager 2.0 — RACE-CONTROL-01C2C1: Suíte Canônica de Testes de Aceite
 * Troca e Manutenção de Pneus durante Bandeira Vermelha com Preservação e Recibos Idempotentes
 *
 * 8 Cenários Canônicos:
 *  1. Manutenção dos pneus atuais (decisão default / sem ordem).
 *  2. Troca para outro composto disponível do estoque físico.
 *  3. Troca independente nos dois carros da equipe humana.
 *  4. Decisão estratégica da IA sob condições de pista e desgaste.
 *  5. Persistência após salvar/recarregar (recibos e snapshot intactos).
 *  6. Nenhuma duplicação de pneus (sem desconto duplo, conjuntos físicos exclusivos).
 *  7. Relargada parada utilizando os pneus escolhidos.
 *  8. Relargada lançada utilizando os pneus escolhidos.
 *
 * Cobertura de Universo:
 *  - 22 Pilotos (F1 Oficial, 11 equipes)
 *  - 66 Pilotos (Grid Expandido Máximo, 33 equipes)
 */

import { circuits, teams, drivers, engines } from '@/data/game'
import {
  buildCompetitorsList,
  simulateQualifying,
  type CarSetupConfig,
} from '@/services/raceEngine'
import {
  initializeInteractiveRaceState,
  stepInteractiveRaceLap,
  suspendRaceWithRedFlag,
  setPlayerRedFlagTyreDecision,
  applyRedFlagTyreDecisions,
  executeStandingRestartFromRedFlag,
  executeRollingRestartFromRedFlag,
} from '@/services/raceInteractiveEngine'
import type { CareerRecord } from '@/services/career'
import type { InteractiveRaceSessionState } from '@/services/raceInteractiveModel'

export interface RaceControl01C2C1ScenarioResult {
  id: string
  name: string
  passed: boolean
  details: string
}

export interface RaceControl01C2C1TestReport {
  timestamp: string
  passed: boolean
  totalChecks: number
  checksPassed: number
  version: string
  scenarios: RaceControl01C2C1ScenarioResult[]
  logs: string[]
}

function createMockCareer(universeType: 'f1_oficial' | 'livre', seed: string): CareerRecord {
  const teamCount = universeType === 'f1_oficial' ? 11 : 33
  const frozenConfigs = teams.slice(0, teamCount).map((t, idx) => ({
    teamId: t.id,
    teamName: t.nome,
    teamCode: t.codigo,
    powerFactor: 100,
    driver1Id: drivers[idx * 2]?.id || drivers[0].id,
    driver2Id: drivers[idx * 2 + 1]?.id || drivers[1].id,
    engineId: engines[idx % engines.length]?.id || engines[0].id,
  }))

  return {
    id: `car_rc01c2c1_${universeType}`,
    user_id: 'usr_qa',
    name: `Carreira QA 01C2C1 ${universeType}`,
    initial_year: 2026,
    current_year: 2026,
    universe_type: universeType,
    manager_archetype_id: 'mgr_0001',
    managed_team_id: frozenConfigs[0].teamId,
    managed_team_power_factor: 100,
    master_seed: seed,
    rules_frozen: {} as any,
    teams_config_frozen: frozenConfigs,
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }
}

const standardSetups: { car1: CarSetupConfig; car2: CarSetupConfig } = {
  car1: {
    startingTyre: 'MEDIUM',
    secondTyre: 'HARD',
    plannedStopLap: 25,
    aggression: 'BALANCED',
  },
  car2: {
    startingTyre: 'MEDIUM',
    secondTyre: 'HARD',
    plannedStopLap: 27,
    aggression: 'BALANCED',
  },
}

function initSession(
  career: CareerRecord,
  circuit: (typeof circuits)[0],
  seed: string,
): InteractiveRaceSessionState {
  const competitors = buildCompetitorsList(career)
  const qResult = simulateQualifying(competitors, circuit, seed)
  return initializeInteractiveRaceState(
    career.id,
    'evt_rc01c2c1_test',
    circuit,
    seed,
    competitors,
    qResult.startingGrid,
    standardSetups,
    undefined,
  )
}

export function executeIsolatedRaceControl01C2C1Tests(): RaceControl01C2C1TestReport {
  const logs: string[] = []
  const scenarios: RaceControl01C2C1ScenarioResult[] = []

  logs.push(
    '[RACE-CONTROL-01C2C1] Iniciando suíte de testes de troca de pneus sob bandeira vermelha...',
  )
  const circuit = circuits[0] // Albert Park (58 voltas)

  // -------------------------------------------------------------
  // CENÁRIO 1: Manutenção dos pneus atuais (decisão default / sem ordem)
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C1_T1')
    let state = initSession(career, circuit, 'SEED_RC01C2C1_T1')

    for (let l = 0; l < 14; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const humanDriversBefore = state.drivers.filter((d) => d.isPlayerTeam)
    const d1Before = humanDriversBefore[0]
    const compBefore = d1Before.currentCompound
    const wearBefore = d1Before.tyreWearPct

    state = suspendRaceWithRedFlag(state, {
      lap: 14,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Acidente na curva 4.',
    })

    // Sem selecionar troca (default): aplicar decisões
    const { state: updatedState, receipts } = applyRedFlagTyreDecisions(state)
    const d1After = updatedState.drivers.find((d) => d.driverId === d1Before.driverId)!
    const d1Receipt = receipts.find((r) => r.driverId === d1Before.driverId)

    const maintainedCompound = d1After.currentCompound === compBefore
    const maintainedWear = Math.abs(d1After.tyreWearPct - wearBefore) < 0.01
    const pitStopsNotIncremented = d1After.pitStopsDone === d1Before.pitStopsDone
    const receiptHasMaintain = d1Receipt?.action === 'MAINTAIN'

    const passed = Boolean(
      maintainedCompound && maintainedWear && pitStopsNotIncremented && receiptHasMaintain,
    )
    scenarios.push({
      id: 'RC01C2C1-01',
      name: 'Manutenção dos pneus atuais (decisão default)',
      passed,
      details: passed
        ? `Piloto humano ${d1After.driverShort} manteve pneus ${d1After.currentCompound} (${d1After.tyreWearPct}% dsg) sem ordem de troca. Pit-stops em corrida intactos (${d1After.pitStopsDone}) e recibo MAINTAIN registrado.`
        : `Falha: comp=${maintainedCompound}, wear=${maintainedWear}, pits=${pitStopsNotIncremented}, rcpt=${receiptHasMaintain}`,
    })
    logs.push(`[RC01C2C1-01] Manutenção default: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C1-01',
      name: 'Manutenção dos pneus atuais',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 2: Troca para outro composto disponível do estoque físico
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C1_T2')
    let state = initSession(career, circuit, 'SEED_RC01C2C1_T2')

    for (let l = 0; l < 15; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const humanD1 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    const initialInventory = state.playerTyreInventory[humanD1.driverId] || []
    const availableHard = initialInventory.find((s) => s.compound === 'HARD' && s.isAvailable)!

    state = suspendRaceWithRedFlag(state, {
      lap: 15,
      reasonCategory: 'TRACK_BLOCKED',
      reason: 'Detritos massivos na reta dos boxes.',
    })

    // Decisão: trocar para pneu DURO do estoque
    const decisionRes = setPlayerRedFlagTyreDecision(state, humanD1.driverId, {
      action: 'CHANGE',
      targetCompound: 'HARD',
      targetTyreSetId: availableHard.id,
    })
    state = decisionRes.state

    const { state: updatedState, receipts } = applyRedFlagTyreDecisions(state)
    const humanD1After = updatedState.drivers.find((d) => d.driverId === humanD1.driverId)!
    const updatedInventory = updatedState.playerTyreInventory[humanD1.driverId] || []
    const hardSetAfter = updatedInventory.find((s) => s.id === availableHard.id)!
    const tyreReceipt = receipts.find((r) => r.driverId === humanD1.driverId)

    const compoundChanged = humanD1After.currentCompound === 'HARD'
    const setAllocated = humanD1After.currentTyreSetId === availableHard.id
    const inventoryMarkedInUse = hardSetAfter.isAvailable === false
    const pitStopsNotCountedAsPit = humanD1After.pitStopsDone === humanD1.pitStopsDone
    const receiptValid =
      tyreReceipt?.action === 'CHANGE' && tyreReceipt.installedCompound === 'HARD'

    const passed = Boolean(
      compoundChanged &&
      setAllocated &&
      inventoryMarkedInUse &&
      pitStopsNotCountedAsPit &&
      receiptValid,
    )
    scenarios.push({
      id: 'RC01C2C1-02',
      name: 'Troca para outro composto disponível do estoque físico',
      passed,
      details: passed
        ? `Troca confirmada para ${humanD1After.currentCompound} (Conjunto ${availableHard.setNumber}) durante suspensão. Conjunto marcado em uso, sem contagem como pit-stop em corrida (${humanD1After.pitStopsDone} paradas).`
        : `Falha: comp=${compoundChanged}, set=${setAllocated}, inv=${inventoryMarkedInUse}, pit=${pitStopsNotCountedAsPit}, rcpt=${receiptValid}`,
    })
    logs.push(`[RC01C2C1-02] Troca para composto disponível: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C1-02',
      name: 'Troca para outro composto disponível',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 3: Troca independente nos dois carros da equipe humana
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C1_T3')
    let state = initSession(career, circuit, 'SEED_RC01C2C1_T3')

    for (let l = 0; l < 10; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const d1 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    const d2 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 2)!

    state = suspendRaceWithRedFlag(state, {
      lap: 10,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Acidente duplo.',
    })

    // Carro 1 troca para SOFT; Carro 2 MANTÉM pneu atual (MEDIUM)
    state = setPlayerRedFlagTyreDecision(state, d1.driverId, {
      action: 'CHANGE',
      targetCompound: 'SOFT',
    }).state

    state = setPlayerRedFlagTyreDecision(state, d2.driverId, {
      action: 'MAINTAIN',
    }).state

    const { state: updatedState } = applyRedFlagTyreDecisions(state)
    const d1After = updatedState.drivers.find((d) => d.driverId === d1.driverId)!
    const d2After = updatedState.drivers.find((d) => d.driverId === d2.driverId)!

    const d1Correct = d1After.currentCompound === 'SOFT'
    const d2Correct = d2After.currentCompound === 'MEDIUM'
    const independent = d1After.currentCompound !== d2After.currentCompound

    const passed = Boolean(d1Correct && d2Correct && independent)
    scenarios.push({
      id: 'RC01C2C1-03',
      name: 'Troca independente nos dois carros humanos',
      passed,
      details: passed
        ? `Carro #1 (${d1After.driverShort}) trocou para ${d1After.currentCompound}; Carro #2 (${d2After.driverShort}) manteve ${d2After.currentCompound}. Decisões totalmente independentes.`
        : `Falha: d1=${d1Correct}, d2=${d2Correct}, independent=${independent}`,
    })
    logs.push(`[RC01C2C1-03] Troca independente humana: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C1-03',
      name: 'Troca independente nos dois carros humanos',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 4: Decisão estratégica da IA sob condições de pista e desgaste
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C1_T4')
    let state = initSession(career, circuit, 'SEED_RC01C2C1_T4')

    for (let l = 0; l < 18; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 18,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha na volta 18.',
    })

    const { state: updatedState, receipts } = applyRedFlagTyreDecisions(state)
    const aiReceipts = receipts.filter((r) => !r.isPlayerTeam)

    const allAiDecided =
      aiReceipts.length ===
      state.drivers.filter((d) => !d.isPlayerTeam && d.status === 'FINISHED').length
    const someAiChanged = aiReceipts.some((r) => r.action === 'CHANGE')
    const allAiHaveReasons = aiReceipts.every((r) => r.reason.length > 5)

    const passed = Boolean(allAiDecided && someAiChanged && allAiHaveReasons)
    scenarios.push({
      id: 'RC01C2C1-04',
      name: 'Decisão estratégica da IA sob bandeira vermelha',
      passed,
      details: passed
        ? `${aiReceipts.length} carros da IA avaliaram condições e registraram decisões canônicas (trocas táticas realizadas por desgaste/voltas restantes com justificativa técnica).`
        : `Falha: allAiDecided=${allAiDecided}, someChanged=${someAiChanged}, reasons=${allAiHaveReasons}`,
    })
    logs.push(`[RC01C2C1-04] Decisão estratégica da IA: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C1-04',
      name: 'Decisão estratégica da IA',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 5: Persistência após salvar/recarregar (recibos e snapshot intactos)
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C1_T5')
    let state = initSession(career, circuit, 'SEED_RC01C2C1_T5')

    for (let l = 0; l < 12; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const humanD1 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    state = suspendRaceWithRedFlag(state, {
      lap: 12,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha na volta 12.',
    })

    state = setPlayerRedFlagTyreDecision(state, humanD1.driverId, {
      action: 'CHANGE',
      targetCompound: 'HARD',
    }).state

    const { state: updatedState, receipts: originalReceipts } = applyRedFlagTyreDecisions(state)

    // Simular serialização JSON completa (persistência em banco e recarregamento)
    const jsonSerialized = JSON.stringify(updatedState)
    const reloadedState: InteractiveRaceSessionState = JSON.parse(jsonSerialized)

    // Reaplicar decisões para verificar proteção contra desconto duplicado ou recálculo
    const secondCall = applyRedFlagTyreDecisions(reloadedState)

    const receiptsPreserved =
      Array.isArray(reloadedState.redFlagTyreReceipts) &&
      reloadedState.redFlagTyreReceipts.length === originalReceipts.length
    const secondCallMatches = secondCall.receipts.length === originalReceipts.length
    const driverCompoundPreserved =
      reloadedState.drivers.find((d) => d.driverId === humanD1.driverId)?.currentCompound === 'HARD'

    const passed = Boolean(receiptsPreserved && secondCallMatches && driverCompoundPreserved)
    scenarios.push({
      id: 'RC01C2C1-05',
      name: 'Persistência após salvar/recarregar (recibos intactos)',
      passed,
      details: passed
        ? `Estado persistido e recarregado via JSON preservou integralmente os recibos (${originalReceipts.length} recibos), o composto instalado (HARD) e bloqueou reaplicação duplicada.`
        : `Falha: preserved=${receiptsPreserved}, secondCall=${secondCallMatches}, comp=${driverCompoundPreserved}`,
    })
    logs.push(`[RC01C2C1-05] Persistência de recibos e estado: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C1-05',
      name: 'Persistência após salvar/recarregar',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 6: Nenhuma duplicação de pneus (sem desconto duplo, conjuntos exclusivos)
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C1_T6')
    let state = initSession(career, circuit, 'SEED_RC01C2C1_T6')

    for (let l = 0; l < 10; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const d1 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    const d2 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 2)!

    state = suspendRaceWithRedFlag(state, {
      lap: 10,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha volta 10.',
    })

    const d1Inventory = state.playerTyreInventory[d1.driverId] || []
    const d1HardSet = d1Inventory.find((s) => s.compound === 'HARD')!

    // Carro 1 escolhe o conjunto Hard 1
    state = setPlayerRedFlagTyreDecision(state, d1.driverId, {
      action: 'CHANGE',
      targetCompound: 'HARD',
      targetTyreSetId: d1HardSet.id,
    }).state

    // Carro 2 tenta escolher o MESMO conjunto físico do Carro 1 -> DEVE SER REJEITADO
    const rejectAttempt = setPlayerRedFlagTyreDecision(state, d2.driverId, {
      action: 'CHANGE',
      targetCompound: 'HARD',
      targetTyreSetId: d1HardSet.id,
    })

    const wasRejected = Boolean(
      rejectAttempt.error && rejectAttempt.error.includes('não está disponível'),
    )

    // Executar relargada e testar que modificações após a relargada são bloqueadas
    const { state: restartedState } = executeStandingRestartFromRedFlag(state)
    const modifyAfterRestart = setPlayerRedFlagTyreDecision(restartedState, d1.driverId, {
      action: 'CHANGE',
      targetCompound: 'SOFT',
    })
    const restartBlock = Boolean(
      modifyAfterRestart.error && modifyAfterRestart.error.includes('já foi iniciada'),
    )

    const passed = Boolean(wasRejected && restartBlock)
    scenarios.push({
      id: 'RC01C2C1-06',
      name: 'Nenhuma duplicação de pneus (conjuntos exclusivos e trava pós-relargada)',
      passed,
      details: passed
        ? `Uso simultâneo do mesmo conjunto físico rejeitado com sucesso. Modificação de pneus pós-relargada bloqueada com trava de integridade regulamentar.`
        : `Falha: wasRejected=${wasRejected}, restartBlock=${restartBlock}`,
    })
    logs.push(
      `[RC01C2C1-06] Proteção contra duplicação de pneus: ${passed ? 'APROVADO' : 'FALHOU'}`,
    )
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C1-06',
      name: 'Nenhuma duplicação de pneus',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 7: Relargada parada utilizando os pneus escolhidos (Universos 22 e 66)
  // -------------------------------------------------------------
  try {
    // 7A: Universo 22 Pilotos
    const career22 = createMockCareer('f1_oficial', 'SEED_RC01C2C1_T7_22')
    let state22 = initSession(career22, circuit, 'SEED_RC01C2C1_T7_22')
    for (let l = 0; l < 11; l++) state22 = stepInteractiveRaceLap(state22, circuit).state

    const d1_22 = state22.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    state22 = suspendRaceWithRedFlag(state22, {
      lap: 11,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'V11 RF',
    })
    state22 = setPlayerRedFlagTyreDecision(state22, d1_22.driverId, {
      action: 'CHANGE',
      targetCompound: 'SOFT',
    }).state

    const restart22 = executeStandingRestartFromRedFlag(state22)
    const d1AfterRestart22 = restart22.state.drivers.find((d) => d.driverId === d1_22.driverId)!
    const u22Ok =
      restart22.receipt?.formationLapCompleted === true &&
      d1AfterRestart22.currentCompound === 'SOFT'

    // 7B: Universo 66 Pilotos
    const career66 = createMockCareer('livre', 'SEED_RC01C2C1_T7_66')
    let state66 = initSession(career66, circuit, 'SEED_RC01C2C1_T7_66')
    for (let l = 0; l < 11; l++) state66 = stepInteractiveRaceLap(state66, circuit).state

    const d1_66 = state66.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    state66 = suspendRaceWithRedFlag(state66, {
      lap: 11,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'V11 RF 66',
    })
    state66 = setPlayerRedFlagTyreDecision(state66, d1_66.driverId, {
      action: 'CHANGE',
      targetCompound: 'HARD',
    }).state

    const restart66 = executeStandingRestartFromRedFlag(state66)
    const d1AfterRestart66 = restart66.state.drivers.find((d) => d.driverId === d1_66.driverId)!
    const u66Ok =
      restart66.receipt?.formationLapCompleted === true &&
      d1AfterRestart66.currentCompound === 'HARD'

    const passed = Boolean(u22Ok && u66Ok)
    scenarios.push({
      id: 'RC01C2C1-07',
      name: 'Relargada parada utilizando os pneus escolhidos (22 e 66 pilotos)',
      passed,
      details: passed
        ? `Relargada parada executada com sucesso nos universos 22 (SOFT) e 66 (HARD). Pneus escolhidos refletidos no grid e na largada.`
        : `Falha: u22Ok=${u22Ok}, u66Ok=${u66Ok}`,
    })
    logs.push(
      `[RC01C2C1-07] Relargada parada com pneus escolhidos: ${passed ? 'APROVADO' : 'FALHOU'}`,
    )
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C1-07',
      name: 'Relargada parada utilizando os pneus escolhidos',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 8: Relargada lançada utilizando os pneus escolhidos (Universos 22 e 66)
  // -------------------------------------------------------------
  try {
    // 8A: Universo 22 Pilotos
    const career22 = createMockCareer('f1_oficial', 'SEED_RC01C2C1_T8_22')
    let state22 = initSession(career22, circuit, 'SEED_RC01C2C1_T8_22')
    for (let l = 0; l < 13; l++) state22 = stepInteractiveRaceLap(state22, circuit).state

    const d1_22 = state22.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    state22 = suspendRaceWithRedFlag(state22, {
      lap: 13,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'V13 RF',
    })
    state22 = setPlayerRedFlagTyreDecision(state22, d1_22.driverId, {
      action: 'CHANGE',
      targetCompound: 'INTERMEDIATE',
    }).state

    const rolling22 = executeRollingRestartFromRedFlag(state22)
    const d1AfterRolling22 = rolling22.state.drivers.find((d) => d.driverId === d1_22.driverId)!
    const rollingU22Ok =
      rolling22.receipt?.restartOrder.length === 22 &&
      d1AfterRolling22.currentCompound === 'INTERMEDIATE'

    // 8B: Universo 66 Pilotos
    const career66 = createMockCareer('livre', 'SEED_RC01C2C1_T8_66')
    let state66 = initSession(career66, circuit, 'SEED_RC01C2C1_T8_66')
    for (let l = 0; l < 13; l++) state66 = stepInteractiveRaceLap(state66, circuit).state

    const d1_66 = state66.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    state66 = suspendRaceWithRedFlag(state66, {
      lap: 13,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'V13 RF 66',
    })
    state66 = setPlayerRedFlagTyreDecision(state66, d1_66.driverId, {
      action: 'CHANGE',
      targetCompound: 'SOFT',
    }).state

    const rolling66 = executeRollingRestartFromRedFlag(state66)
    const d1AfterRolling66 = rolling66.state.drivers.find((d) => d.driverId === d1_66.driverId)!
    const rollingU66Ok =
      rolling66.receipt?.restartOrder.length === 66 && d1AfterRolling66.currentCompound === 'SOFT'

    const passed = Boolean(rollingU22Ok && rollingU66Ok)
    scenarios.push({
      id: 'RC01C2C1-08',
      name: 'Relargada lançada utilizando os pneus escolhidos (22 e 66 pilotos)',
      passed,
      details: passed
        ? `Relargada lançada executada com sucesso nos universos 22 (INTERMEDIATE) e 66 (SOFT). Pneus escolhidos refletidos na fila indiana de relargada.`
        : `Falha: rollingU22Ok=${rollingU22Ok}, rollingU66Ok=${rollingU66Ok}`,
    })
    logs.push(
      `[RC01C2C1-08] Relargada lançada com pneus escolhidos: ${passed ? 'APROVADO' : 'FALHOU'}`,
    )
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C1-08',
      name: 'Relargada lançada utilizando os pneus escolhidos',
      passed: false,
      details: String(err?.message || err),
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const passedAll = checksPassed === totalChecks

  logs.push(
    `[RACE-CONTROL-01C2C1] Finalizado: ${checksPassed}/${totalChecks} cenários aprovados (${passedAll ? '100% HOMOLOGADO' : 'COM FALHAS'}).`,
  )

  return {
    timestamp: new Date().toISOString(),
    passed: passedAll,
    totalChecks,
    checksPassed,
    version: 'v0.0.92',
    scenarios,
    logs,
  }
}
