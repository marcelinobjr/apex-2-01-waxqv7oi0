/**
 * APEX GP Manager 2.0 — RF-TERM-SNAPSHOT-01 Test Suite
 *
 * Valida o encerramento canônico de corridas suspensas sob bandeira vermelha:
 * - RF-TS-01: Suspensão na volta N homologa com snapshot da volta N-1 do histórico persistido.
 * - RF-TS-02: Prova legada sem histórico encerra via frames da UI (options.historicalLapSnapshots).
 * - RF-TS-03: Sem nenhuma fonte de dados históricos encerra provisório com ressalva (resolvedProvisionally: true).
 * - RF-TS-04: Idempotência estrita do recibo ao reprocessar prova já encerrada.
 */

import { circuits } from './game'
import {
  initializeInteractiveRaceState,
  stepInteractiveRaceLap,
  suspendRaceWithRedFlag,
  terminateSuspendedRaceWithRedFlag,
} from '@/services/raceInteractiveEngine'
import {
  simulateQualifying,
  buildCompetitorsList,
  type CarSetupConfig,
} from '@/services/raceEngine'
import type { CareerRecord } from '@/services/career'
import type { InteractiveRaceSessionState } from '@/services/raceInteractiveModel'

export interface RfTermSnapshotScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface RfTermSnapshotTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  totalChecks: number
  checksPassed: number
  passed: boolean
  scenarios: RfTermSnapshotScenarioResult[]
}

function createMockCareer(seed: string): CareerRecord {
  const t = { id: 'team_0001', nome: 'Apex Racing Team', codigo: 'APX' }
  const drivers = [
    { id: 'driver_0001', nome: 'Piloto Um' },
    { id: 'driver_0002', nome: 'Piloto Dois' },
  ]
  const engines = [{ id: 'eng_0001', nome: 'Apex Power' }]

  return {
    id: `car_rf_ts_${seed}`,
    user_id: 'usr_rf_ts_qa',
    name: `Carreira RF-TS QA ${seed}`,
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'f1_oficial',
    manager_archetype_id: 'mgr_0001',
    managed_team_id: t.id,
    managed_team_power_factor: 100,
    master_seed: seed,
    rules_frozen: {} as any,
    teams_config_frozen: [
      {
        teamId: t.id,
        teamName: t.nome,
        teamCode: t.codigo,
        powerFactor: 100,
        driver1Id: drivers[0].id,
        driver2Id: drivers[1].id,
        engineId: engines[0].id,
      },
    ],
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
): { state: InteractiveRaceSessionState; startingGrid: any[] } {
  const competitors = buildCompetitorsList(career)
  const qResult = simulateQualifying(competitors, circuit, seed)
  const state = initializeInteractiveRaceState(
    career.id,
    'evt_rf_ts_suite',
    circuit,
    seed,
    competitors,
    qResult.startingGrid,
    standardSetups,
    undefined,
  )
  return { state, startingGrid: qResult.startingGrid }
}

export function executeRfTermSnapshotTests(): RfTermSnapshotTestSuiteReport {
  const scenarios: RfTermSnapshotScenarioResult[] = []
  const circuit = circuits[0] // Albert Park

  // -------------------------------------------------------------------------
  // RF-TS-01: Suspensão na volta N homologa com snapshot da volta N-1 do histórico persistido
  // -------------------------------------------------------------------------
  {
    try {
      const career = createMockCareer('SEED_TS01')
      let { state, startingGrid } = initSession(career, circuit, 'SEED_TS01')

      // Simular 5 voltas para que o laço grave lapClassificationHistory
      for (let i = 0; i < 5; i++) {
        const stepRes = stepInteractiveRaceLap(state, circuit)
        state = stepRes.state
      }

      // Suspender na volta 5
      state = suspendRaceWithRedFlag(state, {
        lap: 5,
        reasonCategory: 'EXTREME_WEATHER',
        reason: 'Chuva torrencial na volta 5',
      })

      // Encerrar definitivamente SEM options.historicalLapSnapshots
      // Deve usar state.lapClassificationHistory da volta 4 (N-1)
      const res = terminateSuspendedRaceWithRedFlag(state, circuit, 1, startingGrid, {
        origin: 'RACE_CONTROL',
        reason: 'Condições de pista impraticáveis',
        isDecisionValid: true,
      })

      const passed =
        res.success &&
        !res.error &&
        res.receipt !== undefined &&
        res.receipt.regulatoryReferenceLap === 4 &&
        res.receipt.hasHistoricalGap === false &&
        res.state.isFinished === true &&
        res.state.isOfficialized === true

      scenarios.push({
        scenarioId: 'RF-TS-01',
        scenarioName: 'Homologação na volta N-1 a partir do histórico persistido na sessão',
        passed,
        details: passed
          ? `Homologação concluída com sucesso na volta regulamentar ${res.receipt?.regulatoryReferenceLap} sem bloqueio.`
          : `Falha na homologação: success=${res.success}, error=${res.error}, refLap=${res.receipt?.regulatoryReferenceLap}.`,
        metrics: {
          success: res.success,
          error: res.error,
          regulatoryReferenceLap: res.receipt?.regulatoryReferenceLap,
          hasHistoricalGap: res.receipt?.hasHistoricalGap,
        },
      })
    } catch (err: any) {
      scenarios.push({
        scenarioId: 'RF-TS-01',
        scenarioName: 'Homologação na volta N-1 a partir do histórico persistido',
        passed: false,
        details: `Exceção: ${err?.message || err}`,
      })
    }
  }

  // -------------------------------------------------------------------------
  // RF-TS-02: Prova legada sem histórico encerra via frames da UI (options.historicalLapSnapshots)
  // -------------------------------------------------------------------------
  {
    try {
      const career = createMockCareer('SEED_TS02')
      let { state, startingGrid } = initSession(career, circuit, 'SEED_TS02')

      // Simular estado legado: corrida na volta 6, mas lapClassificationHistory inexistente
      state.currentSimulatedLap = 6
      state.lapClassificationHistory = undefined

      state = suspendRaceWithRedFlag(state, {
        lap: 6,
        reasonCategory: 'SEVERE_ACCIDENT',
        reason: 'Acidente múltiplo',
      })

      // Fornecer snapshots via options (simulando a RaceLivePage repassando os lapFrames em memória)
      const mockUiFrames = [1, 2, 3, 4, 5].map((lap) => ({
        lap,
        order: state.drivers.map((d, idx) => ({
          driverId: d.driverId,
          position: idx + 1,
          gapToLeaderS: idx * 1.5,
          totalAccumulatedTimeS: 0,
          status: 'FINISHED',
          lapsCompleted: lap,
        })),
      }))

      const res = terminateSuspendedRaceWithRedFlag(state, circuit, 1, startingGrid, {
        origin: 'PLAYER_FORCED',
        reason: 'Interrupção definitiva pelo jogador',
        isDecisionValid: true,
        options: {
          historicalLapSnapshots: mockUiFrames,
        },
      })

      const passed =
        res.success &&
        !res.error &&
        res.receipt !== undefined &&
        res.receipt.regulatoryReferenceLap === 5 &&
        res.receipt.hasHistoricalGap === false

      scenarios.push({
        scenarioId: 'RF-TS-02',
        scenarioName: 'Prova legada sem histórico persistido encerra com sucesso via frames da UI',
        passed,
        details: passed
          ? `Prova legada homologada na volta regulamentar ${res.receipt?.regulatoryReferenceLap} via options.historicalLapSnapshots.`
          : `Falha na homologação: success=${res.success}, error=${res.error}, refLap=${res.receipt?.regulatoryReferenceLap}.`,
        metrics: {
          success: res.success,
          error: res.error,
          refLap: res.receipt?.regulatoryReferenceLap,
        },
      })
    } catch (err: any) {
      scenarios.push({
        scenarioId: 'RF-TS-02',
        scenarioName: 'Prova legada sem histórico persistido encerra via frames da UI',
        passed: false,
        details: `Exceção: ${err?.message || err}`,
      })
    }
  }

  // -------------------------------------------------------------------------
  // RF-TS-03: Sem nenhuma fonte de dados encerra provisório com ressalva (resolvedProvisionally: true)
  // -------------------------------------------------------------------------
  {
    try {
      const career = createMockCareer('SEED_TS03')
      let { state, startingGrid } = initSession(career, circuit, 'SEED_TS03')

      // Sem histórico e sem frames da UI:
      state.currentSimulatedLap = 7
      state.lapClassificationHistory = undefined

      state = suspendRaceWithRedFlag(state, {
        lap: 7,
        reasonCategory: 'EXTREME_WEATHER',
        reason: 'Tempestade repentina',
      })

      // Chamar sem historicalLapSnapshots
      const res = terminateSuspendedRaceWithRedFlag(state, circuit, 1, startingGrid, {
        origin: 'RACE_CONTROL',
        reason: 'Cancelamento por segurança',
        isDecisionValid: true,
      })

      // Deve encerrar com ressalva provisória em vez de bloquear com erro
      const passed =
        res.success &&
        !res.error &&
        res.receipt !== undefined &&
        res.receipt.hasHistoricalGap === true &&
        res.receipt.resolvedProvisionally === true &&
        res.receipt.regulatoryReferenceLap === 7

      scenarios.push({
        scenarioId: 'RF-TS-03',
        scenarioName: 'Sem nenhuma fonte histórica encerra provisório com ressalva sem bloquear',
        passed,
        details: passed
          ? `Homologado provisoriamente na volta da bandeira (${res.receipt?.regulatoryReferenceLap}) com ressalva registrada no recibo.`
          : `Falha: success=${res.success}, error=${res.error}, provisionally=${res.receipt?.resolvedProvisionally}.`,
        metrics: {
          success: res.success,
          error: res.error,
          resolvedProvisionally: res.receipt?.resolvedProvisionally,
          hasHistoricalGap: res.receipt?.hasHistoricalGap,
        },
      })
    } catch (err: any) {
      scenarios.push({
        scenarioId: 'RF-TS-03',
        scenarioName: 'Sem nenhuma fonte encerra provisório com ressalva',
        passed: false,
        details: `Exceção: ${err?.message || err}`,
      })
    }
  }

  // -------------------------------------------------------------------------
  // RF-TS-04: Idempotência do recibo ao reprocessar prova já encerrada
  // -------------------------------------------------------------------------
  {
    try {
      const career = createMockCareer('SEED_TS04')
      let { state, startingGrid } = initSession(career, circuit, 'SEED_TS04')

      for (let i = 0; i < 3; i++) {
        state = stepInteractiveRaceLap(state, circuit).state
      }

      state = suspendRaceWithRedFlag(state, {
        lap: 3,
        reasonCategory: 'EXTREME_WEATHER',
        reason: 'Pista alagada',
      })

      // Primeiro encerramento
      const res1 = terminateSuspendedRaceWithRedFlag(state, circuit, 1, startingGrid, {
        origin: 'RACE_CONTROL',
        reason: 'Decisão inicial',
        isDecisionValid: true,
      })

      const initialReceipt = res1.receipt

      // Segundo encerramento com o estado já encerrado
      const res2 = terminateSuspendedRaceWithRedFlag(res1.state, circuit, 1, startingGrid, {
        origin: 'PLAYER_FORCED',
        reason: 'Segunda chamada redundante',
        isDecisionValid: true,
      })

      const passed =
        res2.success &&
        res2.receipt !== undefined &&
        res2.receipt.receiptId === initialReceipt?.receiptId &&
        res2.receipt.regulatoryReferenceLap === initialReceipt?.regulatoryReferenceLap

      scenarios.push({
        scenarioId: 'RF-TS-04',
        scenarioName: 'Idempotência do recibo ao reprocessar encerramento',
        passed,
        details: passed
          ? `Recibo idêntico preservado na segunda chamada (${res2.receipt?.receiptId}).`
          : `Falha: res2.success=${res2.success}, id1=${initialReceipt?.receiptId}, id2=${res2.receipt?.receiptId}.`,
        metrics: {
          receiptIdMatch: res2.receipt?.receiptId === initialReceipt?.receiptId,
        },
      })
    } catch (err: any) {
      scenarios.push({
        scenarioId: 'RF-TS-04',
        scenarioName: 'Idempotência do recibo ao reprocessar',
        passed: false,
        details: `Exceção: ${err?.message || err}`,
      })
    }
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length

  return {
    suiteName: 'APEX-RF-TERM-SNAPSHOT-01',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    totalChecks,
    checksPassed,
    passed: checksPassed === totalChecks,
    scenarios,
  }
}
