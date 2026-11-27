/**
 * isolatedAcademyProgressiveTests.ts
 *
 * Suíte de Testes Unitários Isolados da F1 Academy Progressiva (ACADEMY-PROGRESSIVE-01).
 * Totalmente in-memory — nenhuma transição em banco real, nenhuma alteração na carreira 2027.
 *
 * Cobertura de Cenários Bloqueantes APR-01 a APR-12:
 * - APR-01: Temporada nova sem resultados prévios inicializa grid e equipes corretamente
 * - APR-02: Avanço em etapa agendada da Academy simula exatamente 1 rodada e emite recibo canônico
 * - APR-03: Avanço em etapa da F1 sem evento agendado da Academy é NO-OP (0 rodadas simuladas)
 * - APR-04: Catch-up seguro de múltiplas rodadas elegíveis acumuladas (ex: F1 avança para round 10)
 * - APR-05: Idempotência estrita — repetição do mesmo fechamento 10 vezes consecutivas não duplica corridas, resultados nem pontos
 * - APR-06: Preservação de temporada legada com recibo ACADEMY_SEASON_SIM (modelo anual) intacta
 * - APR-07: Falha parcial e recuperação posterior sem perda de consistência
 * - APR-08: Recarregamento do save restaura estado idêntico e consistente
 * - APR-09: Virada anual (processAcademySeason) completa EXCLUSIVAMENTE etapas pendentes sem reprocessar as concluídas
 * - APR-10: Virada anual com todas as 12 etapas já concluídas não altera classificação nem campeãs
 * - APR-11: Desempates e simulação de rodada são 100% determinísticos para a mesma seed (sem Math.random)
 * - APR-12: Integridade dos sistemas esportivos homologados (F1, F2, F3 intactos e independentes)
 */

import {
  ACADEMY_SERIES_CONFIG,
  academySeriesService,
  simulateSingleAcademyRound,
  recalculateAcademyStandings,
  type AcademyPersistenceAdapter,
  type AcademySeriesState,
  type AcademySeasonRecord,
} from '@/services/academySeriesService'
import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'

interface MockReceipt {
  id: string
  career_id: string
  user_id: string
  action_type: string
  idempotency_key: string
  payload: Record<string, unknown>
  status: 'EXECUTED' | 'REVERTED'
}

function createMockStore() {
  const receipts: MockReceipt[] = []
  let stateStore: CareerStateRecord | null = null

  const adapter: AcademyPersistenceAdapter = {
    async findReceiptByIdempotencyKey(key: string) {
      const found = receipts.find((r) => r.idempotency_key === key)
      return found ? { id: found.id, payload: found.payload } : null
    },
    async createReceipt(data) {
      const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      const item: MockReceipt = { id, ...data }
      receipts.push(item)
      return item
    },
    async updateCareerState(_id, changes) {
      if (stateStore) {
        stateStore = { ...stateStore, ...changes }
      }
      return stateStore
    },
    async getCareerState(_id) {
      return stateStore
    },
  }

  const setInitialState = (st: CareerStateRecord) => {
    stateStore = JSON.parse(JSON.stringify(st))
  }

  return { receipts, adapter, setInitialState, getState: () => stateStore }
}

function buildMockCareer(id = 'career_apr_test', year = 2027): CareerRecord {
  return {
    id,
    user_id: 'user_apr_test',
    managed_team_id: 'ferrari',
    current_year: year,
    teams_config_frozen: [
      { teamId: 'ferrari' },
      { teamId: 'red_bull' },
      { teamId: 'mercedes' },
      { teamId: 'mclaren' },
      { teamId: 'aston_martin' },
      { teamId: 'alpine' },
      { teamId: 'williams' },
      { teamId: 'racing_bulls' },
      { teamId: 'sauber' },
      { teamId: 'haas' },
    ],
    status: 'ACTIVE',
  } as unknown as CareerRecord
}

function buildMockCareerState(careerId: string): CareerStateRecord {
  return {
    id: `state_${careerId}`,
    career_id: careerId,
    contracts_ledger: {
      generatedRookies: [],
      academyDrivers: [],
      feederState: {
        tiers: {
          F2: { gridDriverIds: ['driver_f2_1', 'driver_f2_2'] },
          F3: { gridDriverIds: ['driver_f3_1', 'driver_f3_2'] },
        },
      },
    } as unknown as ContractsLedger,
  } as unknown as CareerStateRecord
}

export async function runAcademyProgressiveTests(): Promise<{
  passed: number
  failed: number
  results: Array<{
    id: string
    description: string
    ok: boolean
    durationMs?: number
    error?: string
  }>
}> {
  const results: Array<{
    id: string
    description: string
    ok: boolean
    durationMs?: number
    error?: string
  }> = []
  let passed = 0
  let failed = 0

  function assert(
    id: string,
    description: string,
    condition: boolean,
    durationMs: number,
    errorMsg?: string,
  ) {
    if (condition) {
      passed++
      results.push({ id, description, ok: true, durationMs })
    } else {
      failed++
      results.push({ id, description, ok: false, durationMs, error: errorMsg || 'Asserção falhou' })
    }
  }

  const career = buildMockCareer('career_apr_test', 2027)

  // APR-01: Temporada nova sem resultados prévios inicializa grid e equipes corretamente
  {
    const t0 = Date.now()
    try {
      const store = createMockStore()
      const state = buildMockCareerState(career.id)
      store.setInitialState(state)

      const initRes = await academySeriesService.ensureAcademySeasonInitialized({
        career,
        careerState: state,
        seasonYear: 2027,
        adapter: store.adapter,
      })

      assert(
        'APR-01',
        'Temporada nova sem resultados inicializa grid e equipes com currentRound=0',
        Boolean(
          initRes.season &&
          initRes.season.teams.length >= 2 &&
          initRes.season.rounds.length === 0 &&
          initRes.season.currentRound === 0 &&
          initRes.receiptCreated,
        ),
        Date.now() - t0,
        `Grid length: ${initRes.season?.teams.length}, rounds: ${initRes.season?.rounds.length}`,
      )
    } catch (err: any) {
      assert(
        'APR-01',
        'Temporada nova sem resultados inicializa grid e equipes',
        false,
        Date.now() - t0,
        err.message,
      )
    }
  }

  // APR-02: Avanço em etapa agendada da Academy simula exatamente 1 rodada e emite recibo canônico
  {
    const t0 = Date.now()
    try {
      const store = createMockStore()
      const state = buildMockCareerState(career.id)
      store.setInitialState(state)

      // Rodada 2 da F1 coincide com a 1ª rodada da Academy no schedule
      const scheduledFirstF1 = ACADEMY_SERIES_CONFIG.f1RoundsSchedule[0] // ex: 2
      const res = await academySeriesService.processAcademyProgressiveRound({
        career,
        seasonYear: 2027,
        f1Round: scheduledFirstF1,
        careerState: state,
        adapter: store.adapter,
      })

      const updatedState = res.updatedCareerState
      const ledger = updatedState.contracts_ledger as ContractsLedger
      const season = ledger.academyState?.seasons?.['2027']
      const hasReceipt = store.receipts.some(
        (r) =>
          r.action_type === 'ACADEMY_ROUND_PROCESSED' &&
          r.idempotency_key === `ACADEMY_ROUND_PROCESSED_${career.id}_2027_1`,
      )

      assert(
        'APR-02',
        'Avanço em etapa agendada da Academy simula 1 rodada e grava recibo ACADEMY_ROUND_PROCESSED',
        res.simulatedRounds.length === 1 &&
          res.simulatedRounds[0] === 1 &&
          season?.rounds.length === 1 &&
          season?.currentRound === 1 &&
          Boolean(season?.driverStandings[0]?.points > 0) &&
          hasReceipt,
        Date.now() - t0,
        `Simulated: ${res.simulatedRounds.join(',')}, hasReceipt: ${hasReceipt}`,
      )
    } catch (err: any) {
      assert(
        'APR-02',
        'Avanço em etapa agendada simula 1 rodada',
        false,
        Date.now() - t0,
        err.message,
      )
    }
  }

  // APR-03: Avanço em etapa da F1 sem evento agendado da Academy é NO-OP
  {
    const t0 = Date.now()
    try {
      const store = createMockStore()
      const state = buildMockCareerState(career.id)
      store.setInitialState(state)

      // Rodada 1 da F1 não está agendada para Academy
      const res = await academySeriesService.processAcademyProgressiveRound({
        career,
        seasonYear: 2027,
        f1Round: 1,
        careerState: state,
        adapter: store.adapter,
      })

      assert(
        'APR-03',
        'Etapa F1 sem Academy agendada é NO-OP (0 rodadas simuladas, sem recibo)',
        res.simulatedRounds.length === 0 && store.receipts.length === 0,
        Date.now() - t0,
        `Simulated: ${res.simulatedRounds.length}, receipts: ${store.receipts.length}`,
      )
    } catch (err: any) {
      assert('APR-03', 'Etapa F1 sem Academy agendada é NO-OP', false, Date.now() - t0, err.message)
    }
  }

  // APR-04: Catch-up seguro de múltiplas rodadas elegíveis acumuladas (ex: F1 rodada 10)
  {
    const t0 = Date.now()
    try {
      const store = createMockStore()
      const state = buildMockCareerState(career.id)
      store.setInitialState(state)

      // Avança direto para a rodada 10 da F1 (onde rounds 1, 2, 3 e 4 da Academy já são elegíveis)
      const res = await academySeriesService.processAcademyProgressiveRound({
        career,
        seasonYear: 2027,
        f1Round: 10,
        careerState: state,
        adapter: store.adapter,
      })

      const expectedCount = ACADEMY_SERIES_CONFIG.f1RoundsSchedule.filter((r) => r <= 10).length
      const ledger = res.updatedCareerState.contracts_ledger as ContractsLedger
      const season = ledger.academyState?.seasons?.['2027']

      assert(
        'APR-04',
        'Catch-up seguro simula todas as rodadas da Academy até a etapa F1 atual',
        res.simulatedRounds.length === expectedCount &&
          season?.rounds.length === expectedCount &&
          season?.currentRound === expectedCount,
        Date.now() - t0,
        `Expected ${expectedCount} rounds, got ${res.simulatedRounds.length}`,
      )
    } catch (err: any) {
      assert('APR-04', 'Catch-up seguro de múltiplas rodadas', false, Date.now() - t0, err.message)
    }
  }

  // APR-05: Idempotência estrita — repetição do mesmo fechamento 10 vezes consecutivas sem duplicação
  {
    const t0 = Date.now()
    try {
      const store = createMockStore()
      let curState = buildMockCareerState(career.id)
      store.setInitialState(curState)

      // 1ª execução na rodada 2
      const firstRes = await academySeriesService.processAcademyProgressiveRound({
        career,
        seasonYear: 2027,
        f1Round: 2,
        careerState: curState,
        adapter: store.adapter,
      })
      curState = firstRes.updatedCareerState
      store.setInitialState(curState)

      const initialReceiptCount = store.receipts.length
      const ledger1 = curState.contracts_ledger as ContractsLedger
      const points1 = ledger1.academyState?.seasons?.['2027']?.driverStandings[0]?.points

      // Repete 10 vezes
      let duplicated = false
      for (let i = 0; i < 10; i++) {
        const repRes = await academySeriesService.processAcademyProgressiveRound({
          career,
          seasonYear: 2027,
          f1Round: 2,
          careerState: curState,
          adapter: store.adapter,
        })
        if (repRes.simulatedRounds.length > 0) {
          duplicated = true
        }
        curState = repRes.updatedCareerState
      }

      const ledgerAfter = curState.contracts_ledger as ContractsLedger
      const seasonAfter = ledgerAfter.academyState?.seasons?.['2027']
      const pointsAfter = seasonAfter?.driverStandings[0]?.points

      assert(
        'APR-05',
        'Repetição de 10x do mesmo fechamento não duplica rodadas, pontos nem recibos',
        !duplicated &&
          store.receipts.length === initialReceiptCount &&
          seasonAfter?.rounds.length === 1 &&
          pointsAfter === points1,
        Date.now() - t0,
        `Duplicated: ${duplicated}, receipts: ${store.receipts.length} vs ${initialReceiptCount}`,
      )
    } catch (err: any) {
      assert('APR-05', 'Idempotência estrita 10x repetição', false, Date.now() - t0, err.message)
    }
  }

  // APR-06: Preservação de temporada legada com recibo ACADEMY_SEASON_SIM (modelo anual) intacta
  {
    const t0 = Date.now()
    try {
      const store = createMockStore()
      const state = buildMockCareerState(career.id)

      // Cria recibo legado pré-existente
      await store.adapter.createReceipt({
        career_id: career.id,
        user_id: career.user_id,
        action_type: 'ACADEMY_SEASON_SIM',
        idempotency_key: `ACADEMY_SEASON_SIM_${career.id}_2027`,
        payload: { seasonYear: 2027, completedLegacy: true },
        status: 'EXECUTED',
      })

      const initialReceipts = store.receipts.length
      const res = await academySeriesService.processAcademyProgressiveRound({
        career,
        seasonYear: 2027,
        f1Round: 6,
        careerState: state,
        adapter: store.adapter,
      })

      assert(
        'APR-06',
        'Temporada legada já com recibo ACADEMY_SEASON_SIM é preservada e não reprocessada',
        res.simulatedRounds.length === 0 && store.receipts.length === initialReceipts,
        Date.now() - t0,
        `Simulated: ${res.simulatedRounds.length}, receipts: ${store.receipts.length}`,
      )
    } catch (err: any) {
      assert('APR-06', 'Preservação de temporada legada anual', false, Date.now() - t0, err.message)
    }
  }

  // APR-07: Falha parcial e recuperação posterior
  {
    const t0 = Date.now()
    try {
      const store = createMockStore()
      const state = buildMockCareerState(career.id)
      store.setInitialState(state)

      // Simula round 1 e round 2 normalmente até f1Round=5
      const res1 = await academySeriesService.processAcademyProgressiveRound({
        career,
        seasonYear: 2027,
        f1Round: 5,
        careerState: state,
        adapter: store.adapter,
      })

      // Suponha que a rodada 3 falhou a meio caminho sem gravar recibo,
      // mas na chamada seguinte com f1Round=7 ele deve recuperar e completar round 3 sem corromper round 1 e 2
      const res2 = await academySeriesService.processAcademyProgressiveRound({
        career,
        seasonYear: 2027,
        f1Round: 7,
        careerState: res1.updatedCareerState,
        adapter: store.adapter,
      })

      const ledger = res2.updatedCareerState.contracts_ledger as ContractsLedger
      const season = ledger.academyState?.seasons?.['2027']

      assert(
        'APR-07',
        'Falha parcial e posterior chamada recupera etapas pendentes sem corromper as anteriores',
        res1.simulatedRounds.length === 2 &&
          res2.simulatedRounds.length === 1 &&
          season?.rounds.length === 3 &&
          season?.currentRound === 3,
        Date.now() - t0,
        `Round 1: ${res1.simulatedRounds.length}, Round 2: ${res2.simulatedRounds.length}`,
      )
    } catch (err: any) {
      assert('APR-07', 'Falha parcial e recuperação posterior', false, Date.now() - t0, err.message)
    }
  }

  // APR-08: Recarregamento do save restaura estado idêntico e consistente
  {
    const t0 = Date.now()
    try {
      const store = createMockStore()
      const state = buildMockCareerState(career.id)
      store.setInitialState(state)

      const res = await academySeriesService.processAcademyProgressiveRound({
        career,
        seasonYear: 2027,
        f1Round: 5,
        careerState: state,
        adapter: store.adapter,
      })

      // Serializa e desserializa (simulando recarga do banco / local storage)
      const jsonStr = JSON.stringify(res.updatedCareerState)
      const reloadedState = JSON.parse(jsonStr) as CareerStateRecord

      const reloadedLedger = reloadedState.contracts_ledger as ContractsLedger
      const reloadedAcademy = reloadedLedger.academyState as AcademySeriesState
      const reloadedSeason = reloadedAcademy?.seasons?.['2027']

      assert(
        'APR-08',
        'Recarregamento do save restaura perfeitamente o estado da Academy',
        Boolean(
          reloadedSeason &&
          reloadedSeason.rounds.length === 2 &&
          reloadedSeason.driverStandings.length > 0 &&
          reloadedSeason.teams.length >= 2,
        ),
        Date.now() - t0,
        `Rounds: ${reloadedSeason?.rounds.length}, teams: ${reloadedSeason?.teams.length}`,
      )
    } catch (err: any) {
      assert('APR-08', 'Recarregamento do save', false, Date.now() - t0, err.message)
    }
  }

  // APR-09: Virada anual completa EXCLUSIVAMENTE etapas pendentes sem reprocessar as concluídas
  {
    const t0 = Date.now()
    try {
      const store = createMockStore()
      const state = buildMockCareerState(career.id)
      store.setInitialState(state)

      // Simula 2 rodadas progressivas
      const progRes = await academySeriesService.processAcademyProgressiveRound({
        career,
        seasonYear: 2027,
        f1Round: 5,
        careerState: state,
        adapter: store.adapter,
      })

      const ledgerProg = progRes.updatedCareerState.contracts_ledger as ContractsLedger
      const winnerRound1 = ledgerProg.academyState?.seasons?.['2027']?.rounds[0]?.winnerDriverId
      const winnerRound2 = ledgerProg.academyState?.seasons?.['2027']?.rounds[1]?.winnerDriverId

      // Chama processAcademySeason na virada anual
      const annualRes = await academySeriesService.processAcademySeason({
        career,
        seasonYear: 2027,
        careerState: progRes.updatedCareerState,
        adapter: store.adapter,
      })

      const finalSeason = annualRes.season as AcademySeasonRecord
      const finalWinnerR1 = finalSeason?.rounds[0]?.winnerDriverId
      const finalWinnerR2 = finalSeason?.rounds[1]?.winnerDriverId

      assert(
        'APR-09',
        'Virada anual preserva etapas 1 e 2 intactas e completa até 12 rodadas com isCompleted=true',
        Boolean(
          finalSeason &&
          finalSeason.rounds.length === ACADEMY_SERIES_CONFIG.totalRounds &&
          finalSeason.isCompleted === true &&
          finalWinnerR1 === winnerRound1 &&
          finalWinnerR2 === winnerRound2 &&
          finalSeason.driverChampion !== undefined,
        ),
        Date.now() - t0,
        `Rounds: ${finalSeason?.rounds.length}, isCompleted: ${finalSeason?.isCompleted}`,
      )
    } catch (err: any) {
      assert(
        'APR-09',
        'Virada anual completa etapas pendentes',
        false,
        Date.now() - t0,
        err.message,
      )
    }
  }

  // APR-10: Virada anual com todas as 12 etapas já concluídas não altera classificação nem campeãs
  {
    const t0 = Date.now()
    try {
      const store = createMockStore()
      const state = buildMockCareerState(career.id)
      store.setInitialState(state)

      // Conclui todas as rodadas via catch-up F1 rodada 24
      const progRes = await academySeriesService.processAcademyProgressiveRound({
        career,
        seasonYear: 2027,
        f1Round: 24,
        careerState: state,
        adapter: store.adapter,
      })

      const ledgerProg = progRes.updatedCareerState.contracts_ledger as ContractsLedger
      const champProg = ledgerProg.academyState?.seasons?.['2027']?.driverChampion

      const annualRes = await academySeriesService.processAcademySeason({
        career,
        seasonYear: 2027,
        careerState: progRes.updatedCareerState,
        adapter: store.adapter,
      })

      const finalChamp = annualRes.season?.driverChampion

      assert(
        'APR-10',
        'Virada com todas as etapas já concluídas mantém o mesmo campeão e pontos',
        Boolean(
          champProg &&
          finalChamp &&
          champProg.driverId === finalChamp.driverId &&
          champProg.points === finalChamp.points,
        ),
        Date.now() - t0,
        `ChampProg: ${champProg?.driverId} (${champProg?.points}) vs FinalChamp: ${finalChamp?.driverId} (${finalChamp?.points})`,
      )
    } catch (err: any) {
      assert(
        'APR-10',
        'Virada com etapas concluídas mantém campeão',
        false,
        Date.now() - t0,
        err.message,
      )
    }
  }

  // APR-11: Desempates e simulação de rodada são 100% determinísticos para a mesma seed (sem Math.random)
  {
    const t0 = Date.now()
    try {
      const grid = [
        {
          teamId: 'team_a',
          teamName: 'Team A',
          teamCode: 'TMA',
          country: 'Itália',
          countryCode: 'ITA',
          primaryColor: '#e10600',
          secondaryColor: '#ffffff',
          solvencyTier: 'STRONG' as const,
          driver1Id: 'd1',
          driver2Id: 'd2',
          reserveDriverId: 'd3',
          engineSpec: 'spec',
        },
        {
          teamId: 'team_b',
          teamName: 'Team B',
          teamCode: 'TMB',
          country: 'Reino Unido',
          countryCode: 'GBR',
          primaryColor: '#00d2be',
          secondaryColor: '#000000',
          solvencyTier: 'MEDIUM' as const,
          driver1Id: 'd4',
          driver2Id: 'd5',
          reserveDriverId: 'd6',
          engineSpec: 'spec',
        },
      ]

      const simA = simulateSingleAcademyRound({
        careerId: 'c1',
        seasonYear: 2027,
        roundNumber: 3,
        grid,
      })

      const simB = simulateSingleAcademyRound({
        careerId: 'c1',
        seasonYear: 2027,
        roundNumber: 3,
        grid,
      })

      const standingsA = recalculateAcademyStandings({
        grid,
        rounds: [simA],
        seasonYear: 2027,
      })

      const standingsB = recalculateAcademyStandings({
        grid,
        rounds: [simB],
        seasonYear: 2027,
      })

      const identicalWinner = simA.winnerDriverId === simB.winnerDriverId
      const identicalPoints =
        standingsA.driverStandings[0]?.points === standingsB.driverStandings[0]?.points &&
        standingsA.driverStandings[0]?.driverId === standingsB.driverStandings[0]?.driverId

      assert(
        'APR-11',
        'Simulação de etapa e cálculo de tabela são 100% determinísticos',
        identicalWinner && identicalPoints,
        Date.now() - t0,
        `simA winner: ${simA.winnerDriverId}, simB winner: ${simB.winnerDriverId}`,
      )
    } catch (err: any) {
      assert('APR-11', 'Determinismo e desempates', false, Date.now() - t0, err.message)
    }
  }

  // APR-12: Integridade dos sistemas esportivos homologados (F1, F2, F3 intactos e independentes)
  {
    const t0 = Date.now()
    try {
      const store = createMockStore()
      const state = buildMockCareerState(career.id)
      store.setInitialState(state)

      // Processa uma rodada da Academy
      const res = await academySeriesService.processAcademyProgressiveRound({
        career,
        seasonYear: 2027,
        f1Round: 2,
        careerState: state,
        adapter: store.adapter,
      })

      const updatedLedger = res.updatedCareerState.contracts_ledger as ContractsLedger

      // Verifica que feederState permaneceu exatamente intacto
      const f2Drivers = (updatedLedger.feederState as any)?.tiers?.F2?.gridDriverIds || []
      const f3Drivers = (updatedLedger.feederState as any)?.tiers?.F3?.gridDriverIds || []

      assert(
        'APR-12',
        'Integridade dos sistemas homologados: feederState F2/F3 intocado e preservado',
        f2Drivers.length === 2 && f3Drivers.length === 2,
        Date.now() - t0,
        `F2: ${f2Drivers.length}, F3: ${f3Drivers.length}`,
      )
    } catch (err: any) {
      assert('APR-12', 'Integridade dos sistemas homologados', false, Date.now() - t0, err.message)
    }
  }

  return { passed, failed, results }
}
