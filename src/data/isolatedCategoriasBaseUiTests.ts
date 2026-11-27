/**
 * isolatedCategoriasBaseUiTests.ts
 *
 * Suíte de Testes Unitários Isolados da Seção "Categorias de Base" (CATEGORIAS-BASE-UI-02A).
 * Totalmente in-memory — nenhuma transição em banco real, nenhuma mutação do contracts_ledger.
 *
 * Cobertura de Cenários:
 * - CB-UI-01: Carreira nova sem resultados (feederState nulo/indefinido) retorna estado vazio honesto
 * - CB-UI-02: Carreira em andamento com resultados parciais monta calendário e classificação condizentes
 * - CB-UI-03: Temporadas anteriores concluídas expõem campeões e histórico
 * - CB-UI-04: Consistência entre resultados por etapa e classificação acumulada (vitórias e pontos)
 * - CB-UI-05: Alternância de categorias (F2 vs F3) respeita calendários configurados (12 vs 10 etapas)
 * - CB-UI-06: Alternância de temporadas respeita anos disponíveis persistidos
 * - CB-UI-07: Idempotência de leitura — chamar getFeederOverviewData e getFeederPageData repetidas vezes não altera o estado persistido nem gera mutação
 * - CB-UI-08: Ausência de modificação esportiva — chamadas consecutivas de leitura não alteram standings nem roundResults
 * - CB-UI-09: Visão Geral agrega dados de F2, F3 e Academy sem duplicar lógica de simulação
 * - CB-UI-10: Tratamento seguro de dados parciais da F1 Academy (12 etapas)
 */

import {
  getFeederOverviewData,
  getFeederPageData,
  getFeederHistorySeasons,
  getAcademyCategoryPageData,
  FEEDER_SERIES_CONFIG,
  type FeederTier,
} from '@/services/feederPageService'
import type { FeederSeriesState } from '@/services/feederSeriesService'
import { getAcademyPageData, type AcademySeriesState } from '@/services/academySeriesService'

export interface TestResultItem {
  id: string
  description: string
  ok: boolean
  error?: string
  durationMs?: number
}

export interface SuiteSummary {
  passed: number
  failed: number
  total: number
  results: TestResultItem[]
}

function buildMockFeederStateInProgress(): FeederSeriesState {
  return {
    currentSeasonYear: 2026,
    processedSeasons: [2025],
    graduatedDriverIds: ['drv_past_champ_f2'],
    champions: {
      2025: {
        F2: { driverId: 'drv_past_champ_f2', driverName: 'Paul Aron', points: 210 },
        F3: { driverId: 'drv_past_champ_f3', driverName: 'Leonardo Fornaroli', points: 150 },
      },
    },
    historyByDriver: {
      drv_past_champ_f2: [
        {
          seasonYear: 2025,
          tier: 'F2',
          position: 1,
          points: 210,
          wins: 4,
          podiums: 8,
          ovrStart: 72,
          ovrEnd: 76,
          promotedTo: 'GRADUATED',
        },
      ],
      drv_past_champ_f3: [
        {
          seasonYear: 2025,
          tier: 'F3',
          position: 1,
          points: 150,
          wins: 3,
          podiums: 7,
          ovrStart: 64,
          ovrEnd: 68,
          promotedTo: 'F2',
        },
      ],
    },
    driversRegistry: {
      drv_past_champ_f2: {
        driverId: 'drv_past_champ_f2',
        driverName: 'Paul Aron',
        currentTier: 'GRADUATED',
        seasonsInCurrentTier: 1,
        entrySeasonYear: 2025,
        history: [],
      },
      drv_past_champ_f3: {
        driverId: 'drv_past_champ_f3',
        driverName: 'Leonardo Fornaroli',
        currentTier: 'F2',
        seasonsInCurrentTier: 1,
        entrySeasonYear: 2025,
        history: [],
      },
      drv_f2_leader: {
        driverId: 'drv_f2_leader',
        driverName: 'Gabriel Bortoleto',
        currentTier: 'F2',
        seasonsInCurrentTier: 1,
        entrySeasonYear: 2026,
        history: [],
      },
      drv_f2_p2: {
        driverId: 'drv_f2_p2',
        driverName: 'Isack Hadjar',
        currentTier: 'F2',
        seasonsInCurrentTier: 1,
        entrySeasonYear: 2026,
        history: [],
      },
      drv_f3_leader: {
        driverId: 'drv_f3_leader',
        driverName: 'Gabriele Mini',
        currentTier: 'F3',
        seasonsInCurrentTier: 1,
        entrySeasonYear: 2026,
        history: [],
      },
    },
    tiers: {
      F2: {
        currentRound: 3,
        totalRounds: 12,
        isCompleted: false,
        gridDriverIds: ['drv_f2_leader', 'drv_f2_p2'],
        standings: [
          {
            driverId: 'drv_f2_leader',
            driverName: 'Gabriel Bortoleto',
            position: 1,
            points: 45,
            wins: 2,
            podiums: 2,
            racesCount: 2,
            seasonYear: 2026,
            tier: 'F2',
            previousOvr: 74,
            currentOvr: 74,
          },
          {
            driverId: 'drv_f2_p2',
            driverName: 'Isack Hadjar',
            position: 2,
            points: 33,
            wins: 1,
            podiums: 2,
            racesCount: 2,
            seasonYear: 2026,
            tier: 'F2',
            previousOvr: 73,
            currentOvr: 73,
          },
        ],
        roundResults: [
          {
            tier: 'F2',
            seasonYear: 2026,
            roundNumber: 1,
            f1RoundNumber: 2,
            winnerDriverId: 'drv_f2_leader',
            winnerDriverName: 'Gabriel Bortoleto',
            results: [
              {
                position: 1,
                driverId: 'drv_f2_leader',
                driverName: 'Gabriel Bortoleto',
                points: 25,
                performanceScore: 88,
                isWin: true,
                isPodium: true,
                roundNumber: 1,
              },
              {
                position: 2,
                driverId: 'drv_f2_p2',
                driverName: 'Isack Hadjar',
                points: 18,
                performanceScore: 84,
                isWin: false,
                isPodium: true,
                roundNumber: 1,
              },
            ],
          },
          {
            tier: 'F2',
            seasonYear: 2026,
            roundNumber: 2,
            f1RoundNumber: 4,
            winnerDriverId: 'drv_f2_p2',
            winnerDriverName: 'Isack Hadjar',
            results: [
              {
                position: 1,
                driverId: 'drv_f2_p2',
                driverName: 'Isack Hadjar',
                points: 25,
                performanceScore: 89,
                isWin: true,
                isPodium: true,
                roundNumber: 2,
              },
              {
                position: 2,
                driverId: 'drv_f2_leader',
                driverName: 'Gabriel Bortoleto',
                points: 18,
                performanceScore: 85,
                isWin: false,
                isPodium: true,
                roundNumber: 2,
              },
            ],
          },
        ],
      },
      F3: {
        currentRound: 1,
        totalRounds: 10,
        isCompleted: false,
        gridDriverIds: ['drv_f3_leader'],
        standings: [
          {
            driverId: 'drv_f3_leader',
            driverName: 'Gabriele Mini',
            position: 1,
            points: 25,
            wins: 1,
            podiums: 1,
            racesCount: 1,
            seasonYear: 2026,
            tier: 'F3',
            previousOvr: 66,
            currentOvr: 66,
          },
        ],
        roundResults: [
          {
            tier: 'F3',
            seasonYear: 2026,
            roundNumber: 1,
            f1RoundNumber: 1,
            winnerDriverId: 'drv_f3_leader',
            winnerDriverName: 'Gabriele Mini',
            results: [
              {
                position: 1,
                driverId: 'drv_f3_leader',
                driverName: 'Gabriele Mini',
                points: 25,
                performanceScore: 85,
                isWin: true,
                isPodium: true,
                roundNumber: 1,
              },
            ],
          },
        ],
      },
    },
  }
}

function buildMockAcademyStateInProgress(): AcademySeriesState {
  return {
    currentSeasonYear: 2026,
    processedSeasons: [2025],
    driversRegistry: {},
    seasons: {
      '2026': {
        seasonYear: 2026,
        label: 'F1 Academy 2026',
        teams: [],
        marketMoves: [],
        completedAt: '',
        currentRound: 2,
        isCompleted: false,
        driverStandings: [
          {
            driverId: 'drv_acad_lead',
            driverName: 'Doriane Pin',
            teamId: 'prema',
            teamName: 'Prema Racing',
            points: 50,
            wins: 2,
            podiums: 2,
            position: 1,
            seasonYear: 2026,
            poles: 1,
            dnfs: 0,
            racesCount: 2,
          },
        ],
        teamStandings: [
          {
            teamId: 'prema',
            teamName: 'Prema Racing',
            points: 50,
            position: 1,
            wins: 2,
            podiums: 2,
            seasonYear: 2026,
          },
        ],
        rounds: [
          {
            roundNumber: 1,
            f1RoundNumber: 2,
            winnerDriverId: 'drv_acad_lead',
            winnerDriverName: 'Doriane Pin',
            podiumDriverIds: ['drv_acad_lead'],
          },
          {
            roundNumber: 2,
            f1RoundNumber: 4,
            winnerDriverId: 'drv_acad_lead',
            winnerDriverName: 'Doriane Pin',
            podiumDriverIds: ['drv_acad_lead'],
          },
        ],
      },
    },
  }
}

export async function runCategoriasBaseUiTests(): Promise<SuiteSummary> {
  const results: TestResultItem[] = []

  const assert = (id: string, description: string, ok: boolean, durationMs = 0, error?: string) => {
    results.push({ id, description, ok, durationMs, error })
  }

  // CB-UI-01: Carreira nova sem resultados (feederState nulo/indefinido) retorna estado vazio honesto
  {
    const t0 = Date.now()
    try {
      const overview = getFeederOverviewData(null, null)
      const f2Page = getFeederPageData(null, 'F2')
      const f3Page = getFeederPageData(null, 'F3')

      const ok =
        overview.hasData === false &&
        overview.categories.length === 3 &&
        overview.categories.every((c) => c.completedRounds === 0) &&
        f2Page.hasData === false &&
        f2Page.standings.length === 0 &&
        f2Page.calendar.length === FEEDER_SERIES_CONFIG.tiers.F2.f1RoundsSchedule.length &&
        f3Page.hasData === false &&
        f3Page.standings.length === 0 &&
        f3Page.calendar.length === FEEDER_SERIES_CONFIG.tiers.F3.f1RoundsSchedule.length

      assert(
        'CB-UI-01',
        'Carreira nova sem resultados retorna estado vazio honesto com calendários da config',
        ok,
        Date.now() - t0,
      )
    } catch (err: any) {
      assert(
        'CB-UI-01',
        'Carreira nova sem resultados falhou com exceção',
        false,
        Date.now() - t0,
        err?.message,
      )
    }
  }

  // CB-UI-02: Carreira em andamento com resultados parciais monta calendário e classificação condizentes
  {
    const t0 = Date.now()
    try {
      const feederState = buildMockFeederStateInProgress()
      const f2Page = getFeederPageData(feederState, 'F2')

      const completedInCal = f2Page.calendar.filter((c) => c.completed).length
      const ok =
        f2Page.hasData === true &&
        f2Page.completedRounds === 3 &&
        completedInCal === 3 &&
        f2Page.standings.length === 2 &&
        f2Page.standings[0].driverName === 'Gabriel Bortoleto' &&
        f2Page.standings[0].points === 45 &&
        f2Page.roundClassifications.length === 2

      assert(
        'CB-UI-02',
        'Carreira em andamento reflete dados parciais persistidos sem valores fictícios',
        ok,
        Date.now() - t0,
      )
    } catch (err: any) {
      assert('CB-UI-02', 'Carreira em andamento falhou', false, Date.now() - t0, err?.message)
    }
  }

  // CB-UI-03: Temporadas anteriores concluídas expõem campeões e histórico
  {
    const t0 = Date.now()
    try {
      const feederState = buildMockFeederStateInProgress()
      const historyF2 = getFeederHistorySeasons(feederState, 'F2')
      const f2HistoryPage = getFeederPageData(feederState, 'F2', { seasonYear: 2025 })

      const ok =
        historyF2.length === 1 &&
        historyF2[0].seasonYear === 2025 &&
        historyF2[0].driverChampion?.driverName === 'Paul Aron' &&
        historyF2[0].driverChampion?.points === 210 &&
        f2HistoryPage.isCompleted === true &&
        f2HistoryPage.driverChampion?.driverName === 'Paul Aron'

      assert(
        'CB-UI-03',
        'Temporadas anteriores expõem campeões e dados históricos reais',
        ok,
        Date.now() - t0,
      )
    } catch (err: any) {
      assert('CB-UI-03', 'Histórico de temporadas falhou', false, Date.now() - t0, err?.message)
    }
  }

  // CB-UI-04: Consistência entre resultados por etapa e classificação exibida
  {
    const t0 = Date.now()
    try {
      const feederState = buildMockFeederStateInProgress()
      const f2Page = getFeederPageData(feederState, 'F2')

      const leader = f2Page.standings[0]
      const r1Winner = f2Page.calendar.find((c) => c.roundNumber === 1)?.winnerDriverName
      const r2Winner = f2Page.calendar.find((c) => c.roundNumber === 2)?.winnerDriverName

      const ok =
        leader.driverId === 'drv_f2_leader' &&
        leader.wins === 2 &&
        r1Winner === 'Gabriel Bortoleto' &&
        r2Winner === 'Isack Hadjar'

      assert(
        'CB-UI-04',
        'Consistência entre vencedores de etapas e classificação exibida',
        ok,
        Date.now() - t0,
      )
    } catch (err: any) {
      assert(
        'CB-UI-04',
        'Consistência de classificação falhou',
        false,
        Date.now() - t0,
        err?.message,
      )
    }
  }

  // CB-UI-05: Alternância de categorias (F2 vs F3) respeita calendários configurados (12 vs 10 etapas)
  {
    const t0 = Date.now()
    try {
      const feederState = buildMockFeederStateInProgress()
      const f2Page = getFeederPageData(feederState, 'F2')
      const f3Page = getFeederPageData(feederState, 'F3')

      const f2Rounds = FEEDER_SERIES_CONFIG.tiers.F2.f1RoundsSchedule.length
      const f3Rounds = FEEDER_SERIES_CONFIG.tiers.F3.f1RoundsSchedule.length

      const ok =
        f2Page.scheduledRounds === f2Rounds &&
        f2Page.scheduledRounds === 12 &&
        f3Page.scheduledRounds === f3Rounds &&
        f3Page.scheduledRounds === 10 &&
        f2Page.calendar.length === 12 &&
        f3Page.calendar.length === 10

      assert(
        'CB-UI-05',
        'Alternância F2/F3 lê números de etapas diretamente da config (12 para F2, 10 para F3)',
        ok,
        Date.now() - t0,
      )
    } catch (err: any) {
      assert('CB-UI-05', 'Alternância de categorias falhou', false, Date.now() - t0, err?.message)
    }
  }

  // CB-UI-06: Alternância de temporadas respeita anos disponíveis persistidos
  {
    const t0 = Date.now()
    try {
      const feederState = buildMockFeederStateInProgress()
      const pageCurrent = getFeederPageData(feederState, 'F2', { seasonYear: 2026 })
      const pagePast = getFeederPageData(feederState, 'F2', { seasonYear: 2025 })

      const ok =
        pageCurrent.selectedSeason === 2026 &&
        pageCurrent.isCompleted === false &&
        pagePast.selectedSeason === 2025 &&
        pagePast.isCompleted === true &&
        pageCurrent.availableSeasons.includes(2026) &&
        pageCurrent.availableSeasons.includes(2025)

      assert(
        'CB-UI-06',
        'Alternância de temporadas retorna dados apropriados de cada ano',
        ok,
        Date.now() - t0,
      )
    } catch (err: any) {
      assert('CB-UI-06', 'Alternância de temporadas falhou', false, Date.now() - t0, err?.message)
    }
  }

  // CB-UI-07: Idempotência de leitura — consultas consecutivas não alteram o estado
  {
    const t0 = Date.now()
    try {
      const feederState = buildMockFeederStateInProgress()
      const academyState = buildMockAcademyStateInProgress()

      const stateSnapshotBefore = JSON.stringify({ feederState, academyState })

      // Executa múltiplas leituras em lote
      for (let i = 0; i < 5; i++) {
        getFeederOverviewData(feederState, academyState)
        getFeederPageData(feederState, 'F2')
        getFeederPageData(feederState, 'F3')
        getFeederHistorySeasons(feederState, 'F2')
      }

      const stateSnapshotAfter = JSON.stringify({ feederState, academyState })
      const ok = stateSnapshotBefore === stateSnapshotAfter

      assert(
        'CB-UI-07',
        'Leitura estritamente idempotente e sem efeitos colaterais nos objetos de estado',
        ok,
        Date.now() - t0,
      )
    } catch (err: any) {
      assert('CB-UI-07', 'Idempotência de leitura falhou', false, Date.now() - t0, err?.message)
    }
  }

  // CB-UI-08: Ausência de modificação esportiva
  {
    const t0 = Date.now()
    try {
      const feederState = buildMockFeederStateInProgress()
      const p1 = getFeederPageData(feederState, 'F2')
      const p2 = getFeederPageData(feederState, 'F2')

      const ok =
        JSON.stringify(p1.standings) === JSON.stringify(p2.standings) &&
        JSON.stringify(p1.calendar) === JSON.stringify(p2.calendar) &&
        p1.completedRounds === p2.completedRounds

      assert(
        'CB-UI-08',
        'Consultas consecutivas geram exatamente a mesma estrutura esportiva',
        ok,
        Date.now() - t0,
      )
    } catch (err: any) {
      assert(
        'CB-UI-08',
        'Ausência de modificação esportiva falhou',
        false,
        Date.now() - t0,
        err?.message,
      )
    }
  }

  // CB-UI-09: Visão Geral agrega F2, F3 e Academy sem duplicar simulação
  {
    const t0 = Date.now()
    try {
      const feederState = buildMockFeederStateInProgress()
      const academyState = buildMockAcademyStateInProgress()

      const overview = getFeederOverviewData(feederState, academyState)

      const f2Summary = overview.categories.find((c) => c.tier === 'f2')
      const f3Summary = overview.categories.find((c) => c.tier === 'f3')
      const acadSummary = overview.categories.find((c) => c.tier === 'academy')

      const ok =
        overview.hasData === true &&
        overview.categories.length === 3 &&
        f2Summary?.completedRounds === 3 &&
        f2Summary?.driverLeader?.driverName === 'Gabriel Bortoleto' &&
        f3Summary?.completedRounds === 1 &&
        f3Summary?.driverLeader?.driverName === 'Gabriele Mini' &&
        acadSummary?.completedRounds === 2 &&
        acadSummary?.driverLeader?.driverName === 'Doriane Pin' &&
        overview.recentResults.length > 0 &&
        overview.nextEvents.length > 0

      assert(
        'CB-UI-09',
        'Visão Geral sintetiza F2, F3 e Academy com líderes e próximas etapas reais',
        ok,
        Date.now() - t0,
      )
    } catch (err: any) {
      assert('CB-UI-09', 'Visão Geral síntese falhou', false, Date.now() - t0, err?.message)
    }
  }

  // CB-UI-10: Tratamento seguro do calendário da Academy de 12 etapas na Visão Geral
  {
    const t0 = Date.now()
    try {
      const feederState = buildMockFeederStateInProgress()
      const academyState = buildMockAcademyStateInProgress()

      const overview = getFeederOverviewData(feederState, academyState)
      const acad = overview.categories.find((c) => c.tier === 'academy')

      // A config da Academy deve refletir 12 etapas
      const ok = acad?.scheduledRounds === 12 && acad?.completedRounds === 2

      assert(
        'CB-UI-10',
        'Academy na Visão Geral reflete calendário aprovado de 12 etapas',
        ok,
        Date.now() - t0,
      )
    } catch (err: any) {
      assert(
        'CB-UI-10',
        'Tratamento de 12 etapas da Academy falhou',
        false,
        Date.now() - t0,
        err?.message,
      )
    }
  }

  // CB-UI-11: getAcademyPageData com calendário de 12 etapas e dados em andamento
  {
    const t0 = Date.now()
    try {
      const academyState = buildMockAcademyStateInProgress()
      const pageData = getAcademyPageData(academyState, 2026)

      const ok =
        pageData.label === 'F1 Academy' &&
        pageData.status === 'IN_PROGRESS' &&
        pageData.scheduledRounds === 12 &&
        pageData.completedRounds === 2 &&
        pageData.calendar.length === 12 &&
        pageData.calendar[0].completed === true &&
        pageData.calendar[0].winnerDriverName === 'Doriane Pin' &&
        pageData.calendar[2].completed === false &&
        pageData.drivers.length > 0 &&
        pageData.teams.length > 0 &&
        pageData.drivers[0].driverName === 'Doriane Pin'

      assert(
        'CB-UI-11',
        'getAcademyPageData integra calendário de 12 etapas, rodadas e classificações reais',
        ok,
        Date.now() - t0,
      )
    } catch (err: any) {
      assert(
        'CB-UI-11',
        'getAcademyPageData falhou em temporada em andamento',
        false,
        Date.now() - t0,
        err?.message,
      )
    }
  }

  // CB-UI-12: getAcademyPageData com estado nulo (temporada não iniciada)
  {
    const t0 = Date.now()
    try {
      const pageData = getAcademyPageData(null, 2026)

      const ok =
        pageData.hasData === false &&
        pageData.status === 'NOT_STARTED' &&
        pageData.scheduledRounds === 12 &&
        pageData.completedRounds === 0 &&
        pageData.calendar.length === 12 &&
        pageData.drivers.length === 0 &&
        pageData.teams.length === 0

      assert(
        'CB-UI-12',
        'getAcademyPageData para estado vazio retorna NOT_STARTED com calendário seguro sem inventar dados',
        ok,
        Date.now() - t0,
      )
    } catch (err: any) {
      assert(
        'CB-UI-12',
        'getAcademyPageData falhou para estado nulo',
        false,
        Date.now() - t0,
        err?.message,
      )
    }
  }

  // CB-UI-13: getAcademyCategoryPageData adapter unificado para categorias de base
  {
    const t0 = Date.now()
    try {
      const academyState = buildMockAcademyStateInProgress()
      const categoryData = getAcademyCategoryPageData(academyState, 2026)

      const ok =
        categoryData.tier === 'academy' &&
        categoryData.tierName === 'F1 Academy' &&
        categoryData.status === 'IN_PROGRESS' &&
        categoryData.scheduledRounds === 12 &&
        categoryData.completedRounds === 2 &&
        categoryData.calendar.length === 12 &&
        categoryData.drivers[0].driverName === 'Doriane Pin'

      assert(
        'CB-UI-13',
        'getAcademyCategoryPageData expõe interface unificada FeederCategoryPageData para Academy',
        ok,
        Date.now() - t0,
      )
    } catch (err: any) {
      assert(
        'CB-UI-13',
        'getAcademyCategoryPageData falhou no teste de adaptador',
        false,
        Date.now() - t0,
        err?.message,
      )
    }
  }

  // CB-UI-14: Suporte a temporadas legadas (apenas agregado sem rounds)
  {
    const t0 = Date.now()
    try {
      // Cria estado legado simulando anos anteriores onde só há standings
      const legacyAcademyState: AcademySeriesState = {
        currentSeasonYear: 2025,
        processedSeasons: [2025],
        driversRegistry: {},
        seasons: {
          '2025': {
            seasonYear: 2025,
            label: 'F1 Academy 2025',
            teams: [],
            marketMoves: [],
            completedAt: '2025-11-20T18:00:00Z',
            isCompleted: true,
            driverChampion: {
              driverId: 'pil_marta_garcia',
              driverName: 'Marta García',
              points: 278,
            },
            teamChampion: {
              teamId: 'acad_prema',
              teamName: 'PREMA Racing',
              points: 419,
            },
            rounds: [], // Sem rounds detalhados
            driverStandings: [
              {
                driverId: 'pil_marta_garcia',
                driverName: 'Marta García',
                teamId: 'acad_prema',
                teamName: 'PREMA Racing',
                points: 278,
                wins: 7,
                podiums: 12,
                poles: 5,
                dnfs: 0,
                racesCount: 12,
                seasonYear: 2025,
                position: 1,
              },
            ],
            teamStandings: [
              {
                teamId: 'acad_prema',
                teamName: 'PREMA Racing',
                points: 419,
                wins: 9,
                podiums: 16,
                seasonYear: 2025,
                position: 1,
              },
            ],
          },
        },
      }

      const pageData = getAcademyPageData(legacyAcademyState, 2025)

      const ok =
        pageData.hasData === true &&
        pageData.status === 'COMPLETED' &&
        pageData.drivers.length === 1 &&
        pageData.drivers[0].driverName === 'Marta García' &&
        pageData.highlights.driverChampion?.driverName === 'Marta García' &&
        pageData.calendar.length === 12 // Calendário seguro de 12 etapas gerado da config

      assert(
        'CB-UI-14',
        'getAcademyPageData funciona com temporadas legadas agregadas sem quebrar',
        ok,
        Date.now() - t0,
      )
    } catch (err: any) {
      assert(
        'CB-UI-14',
        'Temporadas legadas falharam na Academy',
        false,
        Date.now() - t0,
        err?.message,
      )
    }
  }

  const passed = results.filter((r) => r.ok).length
  const failed = results.filter((r) => !r.ok).length

  return {
    passed,
    failed,
    total: results.length,
    results,
  }
}
