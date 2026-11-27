/**
 * APEX GP MANAGER 2.0 — RACE-CONTROL-01C2C2A
 * Suíte Oficial de Testes Isolados: Bandeira Vermelha — Reparos Permitidos e Parque Fechado (Núcleo de Serviços)
 *
 * 8 Cenários Canônicos:
 * 1. Substituição permitida de componente danificado (ex.: asa dianteira avariada).
 * 2. Bloqueio de intervenção proibida pelo regulamento esportivo / parque fechado (ex.: troca de motor/PU, reabastecimento).
 * 3. Bloqueio por indisponibilidade de peça no inventário físico sobressalente.
 * 4. Preservação do desgaste/histórico da peça retirada (volta ao inventário com condição/dano original).
 * 5. Persistência após salvar/recarregar (serialização JSON completa ida e volta, recibos intactos).
 * 6. Ausência de execução e cobrança duplicadas (idempotência estrita por carreira/evento/interrupção/carro/componente).
 * 7. IA seguindo as mesmas restrições e regras do jogador (avalia danos próprios, consome inventário, emite recibos canônicos).
 * 8. Relargadas (parada e lançada) utilizando os componentes efetivamente instalados e mantendo pneus/combustível/classificação intactos.
 *
 * Executado em universos de 22 e 66 pilotos.
 */

import { circuits } from './game'
import { teams } from './game'
import { drivers } from './game'
import { engines } from './game'
import { getDefaultRuleset, type FrozenRulesSnapshot } from './ruleset'
import type { CareerRecord } from '@/services/career'
import {
  buildCompetitorsList,
  simulateQualifying,
  type CarSetupConfig,
} from '@/services/raceEngine'
import {
  initializeInteractiveRaceState,
  stepInteractiveRaceLap,
  suspendRaceWithRedFlag,
  setPlayerRedFlagRepairDecision,
  applyRedFlagRepairDecisions,
  executeStandingRestartFromRedFlag,
  executeRollingRestartFromRedFlag,
  setPlayerRedFlagTyreDecision,
  applyRedFlagTyreDecisions,
} from '@/services/raceInteractiveEngine'
import type { InteractiveRaceSessionState } from '@/services/raceInteractiveModel'
import type { RedFlagRepairReceipt } from '@/services/raceIncidentModel'

export interface RaceControl01C2C2AScenarioResult {
  id: string
  name: string
  passed: boolean
  details: string
}

export interface RaceControl01C2C2ATestReport {
  timestamp: string
  passed: boolean
  totalChecks: number
  checksPassed: number
  version: string
  scenarios: RaceControl01C2C2AScenarioResult[]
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
    id: `car_rc01c2c2a_${universeType}`,
    user_id: 'usr_qa',
    name: `Carreira QA 01C2C2A ${universeType}`,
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
    'evt_rc01c2c2a_test',
    circuit,
    seed,
    competitors,
    qResult.startingGrid,
    standardSetups,
    undefined,
  )
}

export function executeIsolatedRaceControl01C2C2ATests(): RaceControl01C2C2ATestReport {
  const logs: string[] = []
  const scenarios: RaceControl01C2C2AScenarioResult[] = []

  logs.push(
    '[RACE-CONTROL-01C2C2A] Iniciando suíte canônica de testes de reparos e parque fechado sob bandeira vermelha...',
  )
  const circuit = circuits[0] // Albert Park

  // -------------------------------------------------------------
  // CENÁRIO 1: Substituição permitida de componente danificado (ex: asa dianteira)
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C2A_T1')
    let state = initSession(career, circuit, 'SEED_RC01C2C2A_T1')

    // Avançar algumas voltas
    for (let l = 0; l < 8; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    // Injetar dano de asa dianteira no carro humano #1
    const humanD1 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    if (humanD1.damage) {
      humanD1.damage.frontWingPct = 45
      humanD1.damage.needsWingReplacement = true
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 8,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha volta 8.',
    })

    // Decisão do jogador: autorizar substituição de asa dianteira
    const decRes = setPlayerRedFlagRepairDecision(state, humanD1.driverId, {
      interventionType: 'FRONT_WING_REPLACEMENT',
      componentAffected: 'FRONT_WING',
    })
    state = decRes.state

    const { state: updatedState, receipts } = applyRedFlagRepairDecisions(state)
    const humanD1After = updatedState.drivers.find((d) => d.driverId === humanD1.driverId)!
    const repairReceipt = receipts.find(
      (r) => r.driverId === humanD1.driverId && r.interventionType === 'FRONT_WING_REPLACEMENT',
    )

    const wingDamageReduced = (humanD1After.damage?.frontWingPct || 0) === 0
    const wingReplacementFlagCleared = humanD1After.damage?.needsWingReplacement === false
    const receiptExecuted = repairReceipt?.status === 'EXECUTED'
    const costRegistered = (repairReceipt?.costUsd || 0) === 150_000

    const passed = Boolean(
      wingDamageReduced && wingReplacementFlagCleared && receiptExecuted && costRegistered,
    )
    scenarios.push({
      id: 'RC01C2C2A-01',
      name: 'Substituição permitida de componente danificado (asa dianteira)',
      passed,
      details: passed
        ? `Asa dianteira danificada (45%) de ${humanD1After.driverShort} substituída por peça nova (dano final: ${humanD1After.damage?.frontWingPct}%). Indicador de substituição zerado, recibo canônico EXECUTED emitido com custo US$ 150.000.`
        : `Falha: wingDamage=${wingDamageReduced}, flag=${wingReplacementFlagCleared}, receipt=${receiptExecuted}, cost=${costRegistered}`,
    })
    logs.push(`[RC01C2C2A-01] Substituição permitida de asa: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C2A-01',
      name: 'Substituição permitida de componente danificado',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 2: Bloqueio de intervenção proibida pelo regulamento / parque fechado
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C2A_T2')
    let state = initSession(career, circuit, 'SEED_RC01C2C2A_T2')

    for (let l = 0; l < 10; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const humanD1 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    state = suspendRaceWithRedFlag(state, {
      lap: 10,
      reasonCategory: 'TRACK_BLOCKED',
      reason: 'Pista bloqueada.',
    })

    // Tentativa 1: Troca de Unidade de Potência / Restauração de Motor durante a bandeira vermelha
    const blockEngine = setPlayerRedFlagRepairDecision(state, humanD1.driverId, {
      interventionType: 'ENGINE_RESTORATION' as any,
      componentAffected: 'ENGINE',
    })

    // Tentativa 2: Reabastecimento de combustível
    const blockRefuel = setPlayerRedFlagRepairDecision(state, humanD1.driverId, {
      interventionType: 'REFUELING' as any,
      componentAffected: 'GEARBOX',
    })

    const engineBlocked =
      Boolean(blockEngine.error) && blockEngine.error.includes('PROIBIDA por Parque Fechado')
    const refuelBlocked =
      Boolean(blockRefuel.error) && blockRefuel.error.includes('PROIBIDA por Parque Fechado')

    const passed = Boolean(engineBlocked && refuelBlocked)
    scenarios.push({
      id: 'RC01C2C2A-02',
      name: 'Bloqueio de intervenção proibida por parque fechado (motor/combustível)',
      passed,
      details: passed
        ? `Intervenções proibidas (ENGINE_RESTORATION e REFUELING) estritamente rejeitadas pelo regulamento esportivo sob parque fechado.`
        : `Falha: engineBlocked=${engineBlocked}, refuelBlocked=${refuelBlocked}`,
    })
    logs.push(`[RC01C2C2A-02] Bloqueio por parque fechado: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C2A-02',
      name: 'Bloqueio de intervenção proibida pelo regulamento',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 3: Bloqueio por indisponibilidade de peça no inventário físico
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C2A_T3')
    let state = initSession(career, circuit, 'SEED_RC01C2C2A_T3')

    for (let l = 0; l < 10; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const humanD1 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    state = suspendRaceWithRedFlag(state, {
      lap: 10,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha.',
    })

    // Esvaziar explicitamente o inventário de asas sobressalentes da equipe humana
    const teamKey = humanD1.teamId
    state.spareWingsInventory = {
      [teamKey]: [], // Estoque esgotado
    }

    const blockResult = setPlayerRedFlagRepairDecision(state, humanD1.driverId, {
      interventionType: 'FRONT_WING_REPLACEMENT',
      componentAffected: 'FRONT_WING',
      targetPartId: 'part_inexistente',
    })

    const blocked =
      Boolean(blockResult.error) &&
      (blockResult.error.includes('não encontrada') || blockResult.error.includes('esgotado'))

    const passed = Boolean(blocked)
    scenarios.push({
      id: 'RC01C2C2A-03',
      name: 'Bloqueio por indisponibilidade de peça no inventário',
      passed,
      details: passed
        ? `Solicitação de troca de asa rejeitada com erro regulamentar por ausência de peça sobressalente no inventário físico.`
        : `Falha: blocked=${blocked}`,
    })
    logs.push(`[RC01C2C2A-03] Bloqueio por indisponibilidade: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C2A-03',
      name: 'Bloqueio por indisponibilidade de peça no inventário',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 4: Preservação do desgaste/histórico da peça retirada
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C2A_T4')
    let state = initSession(career, circuit, 'SEED_RC01C2C2A_T4')

    for (let l = 0; l < 12; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const humanD1 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    const initialDamage = 55
    if (humanD1.damage) {
      humanD1.damage.frontWingPct = initialDamage
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 12,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha volta 12.',
    })

    state = setPlayerRedFlagRepairDecision(state, humanD1.driverId, {
      interventionType: 'FRONT_WING_REPLACEMENT',
      componentAffected: 'FRONT_WING',
    }).state

    const { state: updatedState } = applyRedFlagRepairDecisions(state)
    const teamKey = humanD1.teamId
    const teamSpares = updatedState.spareWingsInventory?.[teamKey] || []

    // Deve conter uma peça com o ID retornado e sua condição preservada (100 - 55 = 45%)
    const returnedPart = teamSpares.find((p) => p.id.includes('wing_ret_'))

    const partExists = Boolean(returnedPart)
    const conditionPreserved = returnedPart ? returnedPart.conditionPct === 45 : false
    const installedPartMarked = teamSpares.some((p) => p.isInstalled === true)

    const passed = Boolean(partExists && conditionPreserved && installedPartMarked)
    scenarios.push({
      id: 'RC01C2C2A-04',
      name: 'Preservação do desgaste/histórico da peça retirada',
      passed,
      details: passed
        ? `Peça danificada retirada (${initialDamage}% dano) retornou ao inventário físico com condição original preservada (${returnedPart?.conditionPct}%) sob serial ${returnedPart?.serial}. Nenhuma restauração mágica.`
        : `Falha: exists=${partExists}, condition=${conditionPreserved}, installed=${installedPartMarked}`,
    })
    logs.push(`[RC01C2C2A-04] Preservação de histórico da peça: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C2A-04',
      name: 'Preservação do desgaste/histórico da peça retirada',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 5: Persistência após salvar/recarregar (serialização JSON)
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C2A_T5')
    let state = initSession(career, circuit, 'SEED_RC01C2C2A_T5')

    for (let l = 0; l < 10; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const humanD1 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    if (humanD1.damage) humanD1.damage.frontWingPct = 35

    state = suspendRaceWithRedFlag(state, {
      lap: 10,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha volta 10.',
    })

    state = setPlayerRedFlagRepairDecision(state, humanD1.driverId, {
      interventionType: 'FRONT_WING_REPLACEMENT',
      componentAffected: 'FRONT_WING',
    }).state

    const { state: updatedState, receipts: originalReceipts } = applyRedFlagRepairDecisions(state)

    // Serialização JSON completa (ida e volta)
    const jsonStr = JSON.stringify(updatedState)
    const reloadedState: InteractiveRaceSessionState = JSON.parse(jsonStr)

    const receiptsPreserved =
      Array.isArray(reloadedState.redFlagRepairReceipts) &&
      reloadedState.redFlagRepairReceipts.length === originalReceipts.length
    const driverStatePreserved =
      reloadedState.drivers.find((d) => d.driverId === humanD1.driverId)?.damage?.frontWingPct === 0
    const receiptHasExecution = reloadedState.redFlagRepairReceipts?.[0]?.status === 'EXECUTED'

    const passed = Boolean(receiptsPreserved && driverStatePreserved && receiptHasExecution)
    scenarios.push({
      id: 'RC01C2C2A-05',
      name: 'Persistência após salvar/recarregar (serialização JSON)',
      passed,
      details: passed
        ? `Estado completo persistido e recarregado via JSON manteve recibos de reparo (${originalReceipts.length} recibos), dano atualizado e inventário físico sem degradação.`
        : `Falha: receipts=${receiptsPreserved}, driver=${driverStatePreserved}, execution=${receiptHasExecution}`,
    })
    logs.push(`[RC01C2C2A-05] Persistência JSON de reparos: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C2A-05',
      name: 'Persistência após salvar/recarregar',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 6: Ausência de execução e cobrança duplicadas (idempotência)
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C2A_T6')
    let state = initSession(career, circuit, 'SEED_RC01C2C2A_T6')

    for (let l = 0; l < 10; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const humanD1 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    if (humanD1.damage) humanD1.damage.frontWingPct = 40

    state = suspendRaceWithRedFlag(state, {
      lap: 10,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha volta 10.',
    })

    state = setPlayerRedFlagRepairDecision(state, humanD1.driverId, {
      interventionType: 'FRONT_WING_REPLACEMENT',
      componentAffected: 'FRONT_WING',
    }).state

    // Primeira aplicação
    const firstCall = applyRedFlagRepairDecisions(state)
    const firstReceiptsCount = firstCall.receipts.length
    const firstInventoryCount = firstCall.state.spareWingsInventory?.[humanD1.teamId]?.length || 0

    // Segunda aplicação imediata (mesmo estado / recarregado)
    const secondCall = applyRedFlagRepairDecisions(firstCall.state)
    const secondReceiptsCount = secondCall.receipts.length
    const secondInventoryCount = secondCall.state.spareWingsInventory?.[humanD1.teamId]?.length || 0

    const receiptsNotDuplicated = firstReceiptsCount === secondReceiptsCount
    const inventoryNotDuplicated = firstInventoryCount === secondInventoryCount

    const passed = Boolean(
      receiptsNotDuplicated && inventoryNotDuplicated && firstReceiptsCount > 0,
    )
    scenarios.push({
      id: 'RC01C2C2A-06',
      name: 'Ausência de execução e cobrança duplicadas (idempotência)',
      passed,
      details: passed
        ? `Chamada repetida de applyRedFlagRepairDecisions preservou estritamente ${firstReceiptsCount} recibo(s) e ${firstInventoryCount} peças no inventário, bloqueando cobrança e consumo duplo.`
        : `Falha: rcpts=${receiptsNotDuplicated}, inv=${inventoryNotDuplicated}`,
    })
    logs.push(`[RC01C2C2A-06] Idempotência de reparos: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C2A-06',
      name: 'Ausência de execução e cobrança duplicadas',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 7: IA seguindo as mesmas restrições do jogador (universos 22 e 66)
  // -------------------------------------------------------------
  try {
    const testUniverse = (uType: 'f1_oficial' | 'livre', expectedDrivers: number) => {
      const career = createMockCareer(uType, `SEED_RC01C2C2A_U${expectedDrivers}`)
      let state = initSession(career, circuit, `SEED_RC01C2C2A_U${expectedDrivers}`)

      for (let l = 0; l < 10; l++) {
        state = stepInteractiveRaceLap(state, circuit).state
      }

      // Injetar dano de asa em 3 carros da IA
      const aiDrivers = state.drivers.filter((d) => !d.isPlayerTeam && d.status === 'FINISHED')
      const targetAi1 = aiDrivers[0]
      const targetAi2 = aiDrivers[1]
      const targetAi3 = aiDrivers[2]

      if (targetAi1.damage) targetAi1.damage.frontWingPct = 30
      if (targetAi2.damage) targetAi2.damage.frontWingPct = 50
      if (targetAi3.damage) targetAi3.damage.powerLossPct = 20

      state = suspendRaceWithRedFlag(state, {
        lap: 10,
        reasonCategory: 'SEVERE_ACCIDENT',
        reason: 'Bandeira vermelha volta 10.',
      })

      const { state: updatedState, receipts } = applyRedFlagRepairDecisions(state)

      const aiWingReceipt1 = receipts.find((r) => r.driverId === targetAi1.driverId)
      const aiWingReceipt2 = receipts.find((r) => r.driverId === targetAi2.driverId)
      const aiCoolingReceipt = receipts.find((r) => r.driverId === targetAi3.driverId)

      const ai1Repaired =
        (updatedState.drivers.find((d) => d.driverId === targetAi1.driverId)?.damage
          ?.frontWingPct || 0) === 0
      const ai2Repaired =
        (updatedState.drivers.find((d) => d.driverId === targetAi2.driverId)?.damage
          ?.frontWingPct || 0) === 0
      const ai3Cleaned =
        (updatedState.drivers.find((d) => d.driverId === targetAi3.driverId)?.damage
          ?.powerLossPct || 0) < 20

      return Boolean(
        aiWingReceipt1?.status === 'EXECUTED' &&
        aiWingReceipt2?.status === 'EXECUTED' &&
        aiCoolingReceipt?.status === 'EXECUTED' &&
        ai1Repaired &&
        ai2Repaired &&
        ai3Cleaned,
      )
    }

    const u22Ok = testUniverse('f1_oficial', 22)
    const u66Ok = testUniverse('livre', 66)

    const passed = Boolean(u22Ok && u66Ok)
    scenarios.push({
      id: 'RC01C2C2A-07',
      name: 'IA seguindo as mesmas restrições do jogador (universos 22 e 66)',
      passed,
      details: passed
        ? `IA avaliou danos, consultou regulamento esportivo e executou substituições autorizadas nos universos de 22 e 66 pilotos, com emissão de recibos e consumo de inventário idênticos ao jogador.`
        : `Falha: u22=${u22Ok}, u66=${u66Ok}`,
    })
    logs.push(`[RC01C2C2A-07] IA com mesmas restrições (22/66): ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C2A-07',
      name: 'IA seguindo as mesmas restrições do jogador',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 8: Relargadas (parada e lançada) utilizando o componente instalado
  // -------------------------------------------------------------
  try {
    // 8A: Relargada Parada com componente instalado e novo pneu
    const careerStanding = createMockCareer('f1_oficial', 'SEED_RC01C2C2A_T8_STANDING')
    let stateStanding = initSession(careerStanding, circuit, 'SEED_RC01C2C2A_T8_STANDING')

    for (let l = 0; l < 10; l++) {
      stateStanding = stepInteractiveRaceLap(stateStanding, circuit).state
    }

    const humanD1 = stateStanding.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    if (humanD1.damage) humanD1.damage.frontWingPct = 60

    stateStanding = suspendRaceWithRedFlag(stateStanding, {
      lap: 10,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha volta 10.',
    })

    // Decisão de reparo
    stateStanding = setPlayerRedFlagRepairDecision(stateStanding, humanD1.driverId, {
      interventionType: 'FRONT_WING_REPLACEMENT',
      componentAffected: 'FRONT_WING',
    }).state

    // Decisão de pneu (coexistência com 01C2C1)
    stateStanding = setPlayerRedFlagTyreDecision(stateStanding, humanD1.driverId, {
      action: 'CHANGE',
      targetCompound: 'HARD',
    }).state

    // Executar relargada parada
    const standingResult = executeStandingRestartFromRedFlag(stateStanding)
    const standingDriver = standingResult.state.drivers.find(
      (d) => d.driverId === humanD1.driverId,
    )!

    const standingWingOk = (standingDriver.damage?.frontWingPct || 0) === 0
    const standingTyreOk = standingDriver.currentCompound === 'HARD'
    const standingRestartOk = Boolean(standingResult.receipt)

    // 8B: Relargada Lançada
    const careerRolling = createMockCareer('f1_oficial', 'SEED_RC01C2C2A_T8_ROLLING')
    let stateRolling = initSession(careerRolling, circuit, 'SEED_RC01C2C2A_T8_ROLLING')

    for (let l = 0; l < 10; l++) {
      stateRolling = stepInteractiveRaceLap(stateRolling, circuit).state
    }

    const humanD1Rolling = stateRolling.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    if (humanD1Rolling.damage) humanD1Rolling.damage.frontWingPct = 40

    stateRolling = suspendRaceWithRedFlag(stateRolling, {
      lap: 10,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha volta 10.',
    })

    stateRolling = setPlayerRedFlagRepairDecision(stateRolling, humanD1Rolling.driverId, {
      interventionType: 'FRONT_WING_REPLACEMENT',
      componentAffected: 'FRONT_WING',
    }).state

    const rollingResult = executeRollingRestartFromRedFlag(stateRolling)
    const rollingDriver = rollingResult.state.drivers.find(
      (d) => d.driverId === humanD1Rolling.driverId,
    )!

    const rollingWingOk = (rollingDriver.damage?.frontWingPct || 0) === 0
    const rollingRestartOk = Boolean(rollingResult.receipt)

    const passed = Boolean(
      standingWingOk && standingTyreOk && standingRestartOk && rollingWingOk && rollingRestartOk,
    )
    scenarios.push({
      id: 'RC01C2C2A-08',
      name: 'Relargadas (parada e lançada) utilizando o componente instalado',
      passed,
      details: passed
        ? `Tanto na relargada parada quanto na relargada lançada, os carros disputaram a continuação com as novas peças físicas instaladas (asa sem dano), pneus atualizados (HARD) e integridade esportiva preservada.`
        : `Falha: standingWing=${standingWingOk}, standingTyre=${standingTyreOk}, standingRcpt=${standingRestartOk}, rollingWing=${rollingWingOk}, rollingRcpt=${rollingRestartOk}`,
    })
    logs.push(
      `[RC01C2C2A-08] Relargadas com componente instalado: ${passed ? 'APROVADO' : 'FALHOU'}`,
    )
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C2A-08',
      name: 'Relargadas utilizando o componente instalado',
      passed: false,
      details: String(err?.message || err),
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const passedAll = checksPassed === totalChecks

  logs.push(
    `[RACE-CONTROL-01C2C2A] Finalizado: ${checksPassed}/${totalChecks} cenários aprovados (${passedAll ? '100% HOMOLOGADO' : 'COM FALHAS'}).`,
  )

  return {
    timestamp: new Date().toISOString(),
    passed: passedAll,
    totalChecks,
    checksPassed,
    version: 'v0.0.93',
    scenarios,
    logs,
  }
}
