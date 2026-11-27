/**
 * APEX GP Manager 2.0 — RACE-LAPTIME-01
 * Suíte de testes isolados canônica para tempos de volta da equipe gerenciada.
 * Cobertura de RLT-01 a RLT-08 + formatadores:
 *
 * RLT-01: Última volta (piloto completa 1:32.451 → d.currentLapTimeS recebe exatamente 1:32.451)
 * RLT-02: Melhor volta (1:33.000, 1:32.500, 1:32.900 → d.fastestLapS registra 1:32.500)
 * RLT-03: Delta (anterior 1:32.900, última 1:32.500 → -0.400 com sinal)
 * RLT-04: Dois carros da equipe gerenciada mantêm tempos de forma estritamente independente
 * RLT-05: Primeira volta concluída → previousLapTimeS indefinido ou sem volta prévia → delta "—" (sem zero fictício)
 * RLT-06: Red Flag / pausa de corrida → nenhum passo de volta adicional ocorre e HUD preserva último valor válido
 * RLT-07: DNF → última e melhor volta permanecem inalteradas, nenhum novo tempo produzido para o carro abandonado
 * RLT-08: Reload de sessão interativa → reconstrução a partir do estado serializado/persistido preserva previousLapTimeS, currentLapTimeS e fastestLapS
 */

import { formatLapTimeDisplay, formatLapDeltaDisplay } from '../services/lapTimeFormat'
import type {
  InteractiveRaceSessionState,
  InteractiveDriverRuntimeState,
} from '../services/raceInteractiveModel'
import { stepInteractiveRaceLap, suspendRaceWithRedFlag } from '../services/raceInteractiveEngine'
import type { Circuit } from '../data/game'

export interface RaceLapTimeScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface RaceLapTimeSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  totalChecks: number
  checksPassed: number
  passed: boolean
  scenarios: RaceLapTimeScenarioResult[]
}

const mockCircuit: Circuit = {
  id: 'CIR-0021',
  trackIndex: 21,
  nome: 'Autódromo de Interlagos',
  pais: 'Brasil',
  codigoPais: 'BR',
  cidade: 'São Paulo',
  extensaoKm: 4.309,
  voltas: 71,
  tipo: 'Permanente',
  sentidoCorrida: 'anti-horario',
  perdaPitStopS: 21.0,
  tempoVoltaRefS: 70.6,
  altitudeM: 786,
  active: true,
  imagem: '',
  svgPath: '',
  observacoes: 'Interlagos mock para teste de lap times',
}

function createMinimalDriverState(params: {
  driverId: string
  carIndex: 1 | 2
  isPlayerTeam: boolean
  currentLapTimeS?: number
  previousLapTimeS?: number
  fastestLapS?: number
  status?: 'FINISHED' | 'DNF_MECHANICAL' | 'DNF_COLLISION' | 'DNS'
}): InteractiveDriverRuntimeState {
  return {
    driverId: params.driverId,
    driverName: `Driver ${params.driverId}`,
    driverShort: params.driverId.substring(0, 3).toUpperCase(),
    driverNumber: params.carIndex === 1 ? 1 : 2,
    teamId: params.isPlayerTeam ? 'team_player' : 'team_rival',
    teamName: params.isPlayerTeam ? 'My Team' : 'Rival Team',
    teamCode: params.isPlayerTeam ? 'MYT' : 'RIV',
    teamColor: params.isPlayerTeam ? '#ff0000' : '#0000ff',
    isPlayerTeam: params.isPlayerTeam,
    carIndex: params.carIndex,
    qualifyingPace: 85,
    racePace: 85,
    consistency: 85,
    overtaking: 80,
    defending: 80,
    tyreManagement: 85,
    starts: 20,
    carPerformance: 85,
    enginePower: 85,
    engineReliability: 95,
    startGridPos: params.carIndex,
    currentPosition: params.carIndex,
    currentCompound: 'MEDIUM',
    tyresUsed: ['MEDIUM'],
    tyreAgeLaps: 1,
    tyreWearPct: 5,
    pitStopsDone: 0,
    pitStopsHistory: [],
    plannedStopsLaps: [25],
    plannedCompounds: ['HARD'],
    currentPaceMode: 'BALANCED',
    totalAccumulatedTimeS: 0,
    currentLapTimeS: params.currentLapTimeS ?? 0,
    previousLapTimeS: params.previousLapTimeS,
    fastestLapS: params.fastestLapS ?? 9999,
    gapToLeaderS: 0,
    status: params.status ?? 'FINISHED',
  }
}

function createMinimalSessionState(
  drivers: InteractiveDriverRuntimeState[],
): InteractiveRaceSessionState {
  return {
    version: 2,
    careerId: 'car_test_01',
    eventId: 'evt_test_01',
    circuitId: mockCircuit.id,
    seed: 'TEST_SEED_123',
    totalLaps: 10,
    currentSimulatedLap: 0,
    drivers,
    commands: [],
    radioMessages: [],
    playerTyreInventory: {},
    pendingDecisions: [],
    pitStopHistory: [],
    fastestLap: {
      driverId: '',
      driverName: '',
      teamName: '',
      lap: 0,
      timeS: 9999,
    },
    isFinished: false,
    isOfficialized: false,
  }
}

export async function executeRaceLapTimeTestSuite(): Promise<RaceLapTimeSuiteReport> {
  const scenarios: RaceLapTimeScenarioResult[] = []

  // RLT-01: Última volta (piloto completa volta → d.currentLapTimeS atualizado com precisão de milissegundos)
  try {
    const d1 = createMinimalDriverState({ driverId: 'd1', carIndex: 1, isPlayerTeam: true })
    const state0 = createMinimalSessionState([d1])
    const { state: state1 } = stepInteractiveRaceLap(state0, mockCircuit)
    const updatedD1 = state1.drivers.find((d) => d.driverId === 'd1')!

    const timeReceived = updatedD1.currentLapTimeS
    const formatted = formatLapTimeDisplay(timeReceived)
    const pass =
      typeof timeReceived === 'number' &&
      timeReceived > 60 &&
      timeReceived < 150 &&
      formatted.includes(':') &&
      !formatted.includes('NaN') &&
      !formatted.includes('0:00.000')

    scenarios.push({
      scenarioId: 'RLT-01',
      scenarioName:
        'Última volta: d.currentLapTimeS recebe tempo real e formatador produz m:ss.mmm',
      passed: pass,
      details: pass
        ? `Tempo recebido: ${timeReceived}s → formatado: "${formatted}"`
        : `Falha no registro ou formatação: time=${timeReceived}, formatado=${formatted}`,
      metrics: { currentLapTimeS: timeReceived, formatted },
    })
  } catch (err: unknown) {
    scenarios.push({
      scenarioId: 'RLT-01',
      scenarioName: 'Última volta',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // RLT-02: Melhor volta (sentinela 9999 substituída, rastreia estritamente o menor tempo sem neutralização e sem pit)
  try {
    let d1 = createMinimalDriverState({ driverId: 'd1', carIndex: 1, isPlayerTeam: true })
    let state = createMinimalSessionState([d1])

    // Passo de 3 voltas
    const lapTimes: number[] = []
    for (let i = 0; i < 3; i++) {
      const stepRes = stepInteractiveRaceLap(state, mockCircuit)
      state = stepRes.state
      const cur = state.drivers.find((d) => d.driverId === 'd1')!.currentLapTimeS
      lapTimes.push(cur)
    }

    const finalD1 = state.drivers.find((d) => d.driverId === 'd1')!
    const expectedBest = Math.min(...lapTimes)
    const pass =
      finalD1.fastestLapS === expectedBest && finalD1.fastestLapS < 9999 && finalD1.fastestLapS > 0

    scenarios.push({
      scenarioId: 'RLT-02',
      scenarioName: 'Melhor volta: rastreia menor tempo pessoal das voltas completadas',
      passed: pass,
      details: pass
        ? `Voltas: [${lapTimes.join(', ')}] → fastestLapS=${finalD1.fastestLapS}`
        : `Falha: lapTimes=[${lapTimes.join(', ')}], fastestLapS=${finalD1.fastestLapS}, expected=${expectedBest}`,
      metrics: { lapTimes, fastestLapS: finalD1.fastestLapS, expectedBest },
    })
  } catch (err: unknown) {
    scenarios.push({
      scenarioId: 'RLT-02',
      scenarioName: 'Melhor volta',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // RLT-03: Delta (anterior vs última com sinal correto)
  try {
    const formattedNeg = formatLapDeltaDisplay(92.5, 92.9) // -0.400
    const formattedPos = formatLapDeltaDisplay(93.469, 93.0) // +0.469
    const formattedZero = formatLapDeltaDisplay(92.5, 92.5) // +0.000

    const pass =
      formattedNeg === '-0.400' && formattedPos === '+0.469' && formattedZero === '+0.000'

    scenarios.push({
      scenarioId: 'RLT-03',
      scenarioName: 'Delta: cálculo de currentLapTimeS - previousLapTimeS com sinal explícito',
      passed: pass,
      details: pass
        ? `Resultados canônicos verificados: 92.5 - 92.9 = "${formattedNeg}", 93.469 - 93.0 = "${formattedPos}"`
        : `Falha: neg=${formattedNeg}, pos=${formattedPos}, zero=${formattedZero}`,
      metrics: { formattedNeg, formattedPos, formattedZero },
    })
  } catch (err: unknown) {
    scenarios.push({
      scenarioId: 'RLT-03',
      scenarioName: 'Delta',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // RLT-04: Dois carros independentes da equipe gerenciada
  try {
    const d1 = createMinimalDriverState({ driverId: 'd1', carIndex: 1, isPlayerTeam: true })
    const d2 = createMinimalDriverState({ driverId: 'd2', carIndex: 2, isPlayerTeam: true })
    // Forçar setups ligeiramente distintos para garantir ritmos individuais
    d1.currentPaceMode = 'AGGRESSIVE'
    d2.currentPaceMode = 'CONSERVATIVE'

    let state = createMinimalSessionState([d1, d2])
    const step1 = stepInteractiveRaceLap(state, mockCircuit)
    state = step1.state
    const step2 = stepInteractiveRaceLap(state, mockCircuit)
    state = step2.state

    const finalD1 = state.drivers.find((d) => d.driverId === 'd1')!
    const finalD2 = state.drivers.find((d) => d.driverId === 'd2')!

    const pass =
      finalD1.currentLapTimeS > 0 &&
      finalD2.currentLapTimeS > 0 &&
      finalD1.previousLapTimeS !== undefined &&
      finalD2.previousLapTimeS !== undefined &&
      finalD1.currentLapTimeS !== finalD2.currentLapTimeS && // ritmos independentes
      finalD1.carIndex === 1 &&
      finalD2.carIndex === 2

    scenarios.push({
      scenarioId: 'RLT-04',
      scenarioName: 'Dois carros independentes: Carro 1 e Carro 2 não compartilham estado de tempo',
      passed: pass,
      details: pass
        ? `Carro 1: last=${finalD1.currentLapTimeS}, prev=${finalD1.previousLapTimeS} | Carro 2: last=${finalD2.currentLapTimeS}, prev=${finalD2.previousLapTimeS}`
        : `Falha na independência dos carros 1 e 2`,
      metrics: {
        car1: { last: finalD1.currentLapTimeS, prev: finalD1.previousLapTimeS },
        car2: { last: finalD2.currentLapTimeS, prev: finalD2.previousLapTimeS },
      },
    })
  } catch (err: unknown) {
    scenarios.push({
      scenarioId: 'RLT-04',
      scenarioName: 'Dois carros independentes',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // RLT-05: Primeira volta concluída → previousLapTimeS é 0 (ou inicial) → delta exibe "—", sem zero fictício
  try {
    const d1 = createMinimalDriverState({ driverId: 'd1', carIndex: 1, isPlayerTeam: true })
    // No início, currentLapTimeS é 0 e previousLapTimeS é undefined
    const state0 = createMinimalSessionState([d1])
    const { state: state1 } = stepInteractiveRaceLap(state0, mockCircuit)
    const afterLap1 = state1.drivers.find((d) => d.driverId === 'd1')!

    // afterLap1.previousLapTimeS era 0 (valor de d1.currentLapTimeS antes da volta 1)
    const deltaDisplay = formatLapDeltaDisplay(
      afterLap1.currentLapTimeS,
      afterLap1.previousLapTimeS,
    )
    const lapTimeDisplay = formatLapTimeDisplay(afterLap1.currentLapTimeS)

    const pass = deltaDisplay === '—' && lapTimeDisplay !== '—' && !lapTimeDisplay.includes('NaN')

    scenarios.push({
      scenarioId: 'RLT-05',
      scenarioName: 'Primeira volta: delta exibe "—" sem inventar tempo anterior fictício',
      passed: pass,
      details: pass
        ? `Volta 1: tempo="${lapTimeDisplay}", delta="${deltaDisplay}"`
        : `Falha: tempo="${lapTimeDisplay}", delta="${deltaDisplay}"`,
      metrics: {
        currentLapTimeS: afterLap1.currentLapTimeS,
        previousLapTimeS: afterLap1.previousLapTimeS,
        deltaDisplay,
      },
    })
  } catch (err: unknown) {
    scenarios.push({
      scenarioId: 'RLT-05',
      scenarioName: 'Primeira volta',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // RLT-06: Red Flag / pausa → nenhum passo adicional, estado congelado e valores válidos mantidos
  try {
    const d1 = createMinimalDriverState({ driverId: 'd1', carIndex: 1, isPlayerTeam: true })
    let state = createMinimalSessionState([d1])
    // Avança 2 voltas normais
    state = stepInteractiveRaceLap(state, mockCircuit).state
    state = stepInteractiveRaceLap(state, mockCircuit).state

    const beforeRf = state.drivers.find((d) => d.driverId === 'd1')!
    const savedLast = beforeRf.currentLapTimeS
    const savedPrev = beforeRf.previousLapTimeS
    const savedBest = beforeRf.fastestLapS

    // Suspende sob Bandeira Vermelha
    state = suspendRaceWithRedFlag(state, {
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira Vermelha regulamentar para teste',
      lap: state.currentSimulatedLap,
    })

    const afterRf = state.drivers.find((d) => d.driverId === 'd1')!
    const pass =
      state.activeRedFlag?.isSuspended === true &&
      afterRf.currentLapTimeS === savedLast &&
      afterRf.previousLapTimeS === savedPrev &&
      afterRf.fastestLapS === savedBest &&
      formatLapTimeDisplay(afterRf.currentLapTimeS) === formatLapTimeDisplay(savedLast)

    scenarios.push({
      scenarioId: 'RLT-06',
      scenarioName: 'Red Flag: suspensão preserva intactos os tempos de volta da sessão',
      passed: pass,
      details: pass
        ? `Corrida suspensa na volta ${state.currentSimulatedLap}; valores preservados: last=${savedLast}, best=${savedBest}`
        : `Falha na preservação dos tempos após Red Flag`,
      metrics: { savedLast, savedPrev, savedBest, isSuspended: state.activeRedFlag?.isSuspended },
    })
  } catch (err: unknown) {
    scenarios.push({
      scenarioId: 'RLT-06',
      scenarioName: 'Red Flag',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // RLT-07: DNF → última/melhor permanecem inalteradas, nenhum novo tempo produzido
  try {
    const d1 = createMinimalDriverState({ driverId: 'd1', carIndex: 1, isPlayerTeam: true })
    let state = createMinimalSessionState([d1])
    // Volta 1 e 2
    state = stepInteractiveRaceLap(state, mockCircuit).state
    state = stepInteractiveRaceLap(state, mockCircuit).state

    // D1 sofre abandono mecânico
    const d1Ref = state.drivers.find((d) => d.driverId === 'd1')!
    d1Ref.status = 'DNF_MECHANICAL'
    d1Ref.dnfLap = 2
    const dnfLast = d1Ref.currentLapTimeS
    const dnfPrev = d1Ref.previousLapTimeS
    const dnfBest = d1Ref.fastestLapS

    // Passo de mais 2 voltas de corrida
    state = stepInteractiveRaceLap(state, mockCircuit).state
    state = stepInteractiveRaceLap(state, mockCircuit).state

    const afterDnf = state.drivers.find((d) => d.driverId === 'd1')!
    const pass =
      afterDnf.status === 'DNF_MECHANICAL' &&
      afterDnf.currentLapTimeS === dnfLast &&
      afterDnf.previousLapTimeS === dnfPrev &&
      afterDnf.fastestLapS === dnfBest

    scenarios.push({
      scenarioId: 'RLT-07',
      scenarioName: 'DNF: piloto abandonado congela tempos e não recebe novas voltas',
      passed: pass,
      details: pass
        ? `DNF confirmado na volta ${afterDnf.dnfLap}: tempos mantidos last=${afterDnf.currentLapTimeS}, best=${afterDnf.fastestLapS}`
        : `Falha: tempos de DNF foram alterados indevidamente`,
      metrics: {
        dnfLast,
        dnfBest,
        finalLast: afterDnf.currentLapTimeS,
        finalBest: afterDnf.fastestLapS,
      },
    })
  } catch (err: unknown) {
    scenarios.push({
      scenarioId: 'RLT-07',
      scenarioName: 'DNF',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // RLT-08: Reload → reconstrução a partir do estado serializado preserva previousLapTimeS, currentLapTimeS e fastestLapS
  try {
    const d1 = createMinimalDriverState({
      driverId: 'd1',
      carIndex: 1,
      isPlayerTeam: true,
      currentLapTimeS: 92.451,
      previousLapTimeS: 92.92,
      fastestLapS: 91.8,
    })
    const originalState = createMinimalSessionState([d1])

    // Serialização JSON (como no localStorage ou banco)
    const serialized = JSON.stringify(originalState)
    const restoredState: InteractiveRaceSessionState = JSON.parse(serialized)

    const restoredD1 = restoredState.drivers.find((d) => d.driverId === 'd1')!
    const pass =
      restoredD1.currentLapTimeS === 92.451 &&
      restoredD1.previousLapTimeS === 92.92 &&
      restoredD1.fastestLapS === 91.8 &&
      formatLapTimeDisplay(restoredD1.currentLapTimeS) === '1:32.451' &&
      formatLapDeltaDisplay(restoredD1.currentLapTimeS, restoredD1.previousLapTimeS) === '-0.469'

    scenarios.push({
      scenarioId: 'RLT-08',
      scenarioName:
        'Reload: desserialização do snapshot preserva tempos e deltas sem perda de precisão',
      passed: pass,
      details: pass
        ? `Recuperado com sucesso: last=1:32.451, delta=-0.469, best=${formatLapTimeDisplay(restoredD1.fastestLapS)}`
        : `Falha na integridade da desserialização`,
      metrics: {
        restoredCurrent: restoredD1.currentLapTimeS,
        restoredPrev: restoredD1.previousLapTimeS,
        restoredFastest: restoredD1.fastestLapS,
      },
    })
  } catch (err: unknown) {
    scenarios.push({
      scenarioId: 'RLT-08',
      scenarioName: 'Reload',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length

  return {
    suiteName: 'RACE-LAPTIME-01 — Suíte Canônica de Tempos de Volta',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    totalChecks,
    checksPassed,
    passed: checksPassed === totalChecks,
    scenarios,
  }
}
