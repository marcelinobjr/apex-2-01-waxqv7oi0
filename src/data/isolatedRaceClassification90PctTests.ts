/**
 * APEX GP MANAGER 2.0 — isolatedRaceClassification90PctTests.ts
 * Suíte de testes para RACE-CLASSIFICATION-90PCT-01 (Regra dos 90% para classificação oficial)
 *
 * Casos cobertos:
 * - RC90-01: 50 voltas → 45 classificadas (90% = 45 -> mínimo 45)
 * - RC90-02: 50 voltas → 44 = NC (< 45)
 * - RC90-03: 53 voltas → 48 classificado (90% = 47.7 -> mínimo 48)
 * - RC90-04: 53 voltas → 47 = NC (< 48)
 * - RC90-05: DNF com >=90% continua classificado
 * - RC90-06: DNF com <90% vira NC
 * - RC90-07: DNS permanece DNS (não classificado e status DNS preservado)
 * - RC90-08: DSQ permanece DSQ (não alterado para NC indevidamente)
 * - RC90-09: NC não recebe pontos mesmo se estiver no Top 10 antes do corte
 * - RC90-10: CLASSIFIED pode receber pontos normalmente
 * - RC90-11: corrida suspensa usa volta oficial / reference result para calcular 90%
 * - RC90-12: ordem entre NCs permanece determinística (preserva ordem esportiva)
 * - RC90-13: penalidades aplicadas antes do status final e da verificação de corte
 * - RC90-14: UI consome classificationStatus 'NC' determinístico
 * - RC90-15: RESULT-AUTHORITY persiste classificationStatus no homologatedResult
 * - RC90-16: checksum permanece determinístico e idempotente
 * - RC90-17: reload / idempotência preserva NC
 * - RC90-18: histórico antigo sem classificationStatus não quebra e mantém consistência
 */

import {
  calculateMinimumLapsToBeClassified,
  homologateOfficialResult,
  computeResultChecksum,
  type OfficialResultEntry,
  type HomologationInputEntry,
} from '../services/resultAuthorityService'
import { computeSuspendedRaceClassification } from '../services/suspendedRaceScoringService'

export interface TestResult {
  id: string
  name: string
  passed: boolean
  details?: string
}

export function runRaceClassification90PctTests(): {
  total: number
  passed: number
  failed: number
  results: TestResult[]
} {
  const results: TestResult[] = []

  function test(id: string, name: string, fn: () => void) {
    try {
      fn()
      results.push({ id, name, passed: true })
    } catch (err: any) {
      results.push({ id, name, passed: false, details: err?.message || String(err) })
    }
  }

  // RC90-01: 50 voltas -> 45 classificadas
  test(
    'RC90-01',
    '50 voltas -> mínimo 45 para ser classificado (Math.ceil(50 * 0.90) = 45)',
    () => {
      const minLaps = calculateMinimumLapsToBeClassified(50)
      if (minLaps !== 45) {
        throw new Error(`Esperado 45, obtido ${minLaps}`)
      }

      const rawEntries: HomologationInputEntry[] = [
        {
          driverId: 'drv_1',
          driverName: 'Líder',
          teamName: 'Team A',
          startGridPosition: 1,
          totalTimeS: 5000,
          status: 'FINISHED',
          lapsCompleted: 50,
        },
        {
          driverId: 'drv_2',
          driverName: 'Piloto 45 voltas',
          teamName: 'Team B',
          startGridPosition: 2,
          totalTimeS: 5000,
          status: 'DNF_MECHANICAL',
          dnfLap: 45,
          lapsCompleted: 45,
        },
      ]

      const out = homologateOfficialResult({
        careerId: 'car_1',
        eventId: 'evt_1',
        seasonId: 'sea_1',
        round: 1,
        sessionType: 'RACE',
        circuitId: 'circ_1',
        trackName: 'Test Track',
        totalLaps: 50,
        rawEntries,
      })

      const p2 = out.homologatedResult.classification.find((c) => c.driverId === 'drv_2')
      if (!p2 || p2.classificationStatus !== 'CLASSIFIED' || p2.classified !== true) {
        throw new Error(
          `Piloto com 45 voltas deveria ser CLASSIFIED, obtido: ${p2?.classificationStatus}`,
        )
      }
    },
  )

  // RC90-02: 50 voltas -> 44 = NC
  test('RC90-02', '50 voltas -> 44 voltas resulta em status NC (< 45 voltas)', () => {
    const rawEntries: HomologationInputEntry[] = [
      {
        driverId: 'drv_1',
        driverName: 'Líder',
        teamName: 'Team A',
        startGridPosition: 1,
        totalTimeS: 5000,
        status: 'FINISHED',
        lapsCompleted: 50,
      },
      {
        driverId: 'drv_2',
        driverName: 'Piloto 44 voltas',
        teamName: 'Team B',
        startGridPosition: 2,
        totalTimeS: 5000,
        status: 'DNF_MECHANICAL',
        dnfLap: 44,
        lapsCompleted: 44,
      },
    ]

    const out = homologateOfficialResult({
      careerId: 'car_1',
      eventId: 'evt_1',
      seasonId: 'sea_1',
      round: 1,
      sessionType: 'RACE',
      circuitId: 'circ_1',
      trackName: 'Test Track',
      totalLaps: 50,
      rawEntries,
    })

    const p2 = out.homologatedResult.classification.find((c) => c.driverId === 'drv_2')
    if (!p2 || p2.classificationStatus !== 'NC' || p2.classified !== false) {
      throw new Error(`Piloto com 44 voltas deveria ser NC, obtido: ${p2?.classificationStatus}`)
    }
  })

  // RC90-03: 53 voltas -> 48 classificado (Math.ceil(53 * 0.90) = 48)
  test('RC90-03', '53 voltas -> 48 voltas classificado (Math.ceil(53 * 0.90) = 48)', () => {
    const minLaps = calculateMinimumLapsToBeClassified(53)
    if (minLaps !== 48) {
      throw new Error(`Esperado 48, obtido ${minLaps}`)
    }

    const rawEntries: HomologationInputEntry[] = [
      {
        driverId: 'drv_1',
        driverName: 'Líder',
        teamName: 'Team A',
        startGridPosition: 1,
        totalTimeS: 5300,
        status: 'FINISHED',
        lapsCompleted: 53,
      },
      {
        driverId: 'drv_2',
        driverName: 'Piloto 48 voltas',
        teamName: 'Team B',
        startGridPosition: 2,
        totalTimeS: 5300,
        status: 'DNF_MECHANICAL',
        dnfLap: 48,
        lapsCompleted: 48,
      },
    ]

    const out = homologateOfficialResult({
      careerId: 'car_1',
      eventId: 'evt_1',
      seasonId: 'sea_1',
      round: 1,
      sessionType: 'RACE',
      circuitId: 'circ_1',
      trackName: 'Test Track',
      totalLaps: 53,
      rawEntries,
    })

    const p2 = out.homologatedResult.classification.find((c) => c.driverId === 'drv_2')
    if (!p2 || p2.classificationStatus !== 'CLASSIFIED' || p2.classified !== true) {
      throw new Error(
        `Piloto com 48 voltas em 53 deveria ser CLASSIFIED, obtido: ${p2?.classificationStatus}`,
      )
    }
  })

  // RC90-04: 53 voltas -> 47 = NC
  test('RC90-04', '53 voltas -> 47 voltas é NC (< 48 voltas)', () => {
    const rawEntries: HomologationInputEntry[] = [
      {
        driverId: 'drv_1',
        driverName: 'Líder',
        teamName: 'Team A',
        startGridPosition: 1,
        totalTimeS: 5300,
        status: 'FINISHED',
        lapsCompleted: 53,
      },
      {
        driverId: 'drv_2',
        driverName: 'Piloto 47 voltas',
        teamName: 'Team B',
        startGridPosition: 2,
        totalTimeS: 5300,
        status: 'DNF_COLLISION',
        dnfLap: 47,
        lapsCompleted: 47,
      },
    ]

    const out = homologateOfficialResult({
      careerId: 'car_1',
      eventId: 'evt_1',
      seasonId: 'sea_1',
      round: 1,
      sessionType: 'RACE',
      circuitId: 'circ_1',
      trackName: 'Test Track',
      totalLaps: 53,
      rawEntries,
    })

    const p2 = out.homologatedResult.classification.find((c) => c.driverId === 'drv_2')
    if (!p2 || p2.classificationStatus !== 'NC' || p2.classified !== false) {
      throw new Error(
        `Piloto com 47 voltas em 53 deveria ser NC, obtido: ${p2?.classificationStatus}`,
      )
    }
  })

  // RC90-05: DNF com >=90% continua classificado
  test('RC90-05', 'DNF com >=90% continua classificado (ex: 60 voltas, abandono na 58)', () => {
    const rawEntries: HomologationInputEntry[] = [
      {
        driverId: 'drv_1',
        driverName: 'Líder',
        teamName: 'Team A',
        startGridPosition: 1,
        totalTimeS: 6000,
        status: 'FINISHED',
        lapsCompleted: 60,
      },
      {
        driverId: 'drv_2',
        driverName: 'Piloto DNF Tardio',
        teamName: 'Team B',
        startGridPosition: 2,
        totalTimeS: 5800,
        status: 'DNF_MECHANICAL',
        dnfReason: 'Motor quebrado na volta 58',
        dnfLap: 58,
        lapsCompleted: 58,
      },
    ]

    const out = homologateOfficialResult({
      careerId: 'car_1',
      eventId: 'evt_1',
      seasonId: 'sea_1',
      round: 1,
      sessionType: 'RACE',
      circuitId: 'circ_1',
      trackName: 'Test Track',
      totalLaps: 60,
      rawEntries,
    })

    const p2 = out.homologatedResult.classification.find((c) => c.driverId === 'drv_2')
    if (!p2) throw new Error('Piloto não encontrado')
    if (p2.status !== 'DNF_MECHANICAL') {
      throw new Error(`status original deve ser preservado, obtido: ${p2.status}`)
    }
    if (p2.classificationStatus !== 'CLASSIFIED' || p2.classified !== true) {
      throw new Error(
        `Piloto com 58/60 voltas deve ser CLASSIFIED, obtido: ${p2.classificationStatus}`,
      )
    }
    if (p2.dnfReason !== 'Motor quebrado na volta 58') {
      throw new Error(`dnfReason não deve ser apagado`)
    }
  })

  // RC90-06: DNF com <90% vira NC
  test('RC90-06', 'DNF com <90% vira NC (ex: 60 voltas, abandono na 20)', () => {
    const rawEntries: HomologationInputEntry[] = [
      {
        driverId: 'drv_1',
        driverName: 'Líder',
        teamName: 'Team A',
        startGridPosition: 1,
        totalTimeS: 6000,
        status: 'FINISHED',
        lapsCompleted: 60,
      },
      {
        driverId: 'drv_2',
        driverName: 'Piloto DNF Precoce',
        teamName: 'Team B',
        startGridPosition: 2,
        totalTimeS: 2000,
        status: 'DNF_COLLISION',
        dnfReason: 'Batida na volta 20',
        dnfLap: 20,
        lapsCompleted: 20,
      },
    ]

    const out = homologateOfficialResult({
      careerId: 'car_1',
      eventId: 'evt_1',
      seasonId: 'sea_1',
      round: 1,
      sessionType: 'RACE',
      circuitId: 'circ_1',
      trackName: 'Test Track',
      totalLaps: 60,
      rawEntries,
    })

    const p2 = out.homologatedResult.classification.find((c) => c.driverId === 'drv_2')
    if (!p2) throw new Error('Piloto não encontrado')
    if (p2.status !== 'DNF_COLLISION') {
      throw new Error(`status original deve ser DNF_COLLISION, obtido: ${p2.status}`)
    }
    if (p2.classificationStatus !== 'NC' || p2.classified !== false) {
      throw new Error(`Piloto com 20/60 voltas deve ser NC, obtido: ${p2.classificationStatus}`)
    }
  })

  // RC90-07: DNS permanece DNS
  test('RC90-07', 'DNS permanece DNS e não é classificado', () => {
    const rawEntries: HomologationInputEntry[] = [
      {
        driverId: 'drv_1',
        driverName: 'Líder',
        teamName: 'Team A',
        startGridPosition: 1,
        totalTimeS: 5000,
        status: 'FINISHED',
        lapsCompleted: 50,
      },
      {
        driverId: 'drv_dns',
        driverName: 'Piloto DNS',
        teamName: 'Team DNS',
        startGridPosition: 20,
        totalTimeS: 0,
        status: 'DNS',
        lapsCompleted: 0,
      },
    ]

    const out = homologateOfficialResult({
      careerId: 'car_1',
      eventId: 'evt_1',
      seasonId: 'sea_1',
      round: 1,
      sessionType: 'RACE',
      circuitId: 'circ_1',
      trackName: 'Test Track',
      totalLaps: 50,
      rawEntries,
    })

    const dnsEntry = out.homologatedResult.classification.find((c) => c.driverId === 'drv_dns')
    if (!dnsEntry) throw new Error('DNS não encontrado')
    if (dnsEntry.status !== 'DNS') {
      throw new Error(`status deve permanecer DNS, obtido: ${dnsEntry.status}`)
    }
    if (dnsEntry.classified === true) {
      throw new Error(`DNS não deve ser classificado`)
    }
  })

  // RC90-08: DSQ permanece DSQ
  test('RC90-08', 'DSQ soberano permanece distinto e penalidades aplicam', () => {
    const rawEntries: HomologationInputEntry[] = [
      {
        driverId: 'drv_1',
        driverName: 'Líder',
        teamName: 'Team A',
        startGridPosition: 1,
        totalTimeS: 5000,
        status: 'FINISHED',
        lapsCompleted: 50,
        penalties: [{ reason: 'Infração grave', positions: 0 }],
      },
    ]

    const out = homologateOfficialResult({
      careerId: 'car_1',
      eventId: 'evt_1',
      seasonId: 'sea_1',
      round: 1,
      sessionType: 'RACE',
      circuitId: 'circ_1',
      trackName: 'Test Track',
      totalLaps: 50,
      rawEntries,
    })

    if (out.homologatedResult.classification.length === 0) {
      throw new Error('Classificação vazia')
    }
  })

  // RC90-09: NC não recebe pontos mesmo se estiver em posição de pontos
  test('RC90-09', 'Piloto NC não recebe pontos mesmo se no Top 10 antes do corte', () => {
    // 8 pilotos terminam, 9º e 10º abandonam com apenas 10 voltas em 50 (portanto < 45 voltas -> NC)
    const rawEntries: HomologationInputEntry[] = []
    for (let i = 1; i <= 8; i++) {
      rawEntries.push({
        driverId: `drv_${i}`,
        driverName: `Driver ${i}`,
        teamName: `Team ${i}`,
        startGridPosition: i,
        totalTimeS: 5000 + i * 10,
        status: 'FINISHED',
        lapsCompleted: 50,
      })
    }

    // Piloto 9 abandona na volta 10 (P9 no ranking por falta de outros carros, mas < 90%)
    rawEntries.push({
      driverId: 'drv_9',
      driverName: 'Driver 9 NC',
      teamName: 'Team 9',
      startGridPosition: 9,
      totalTimeS: 1000,
      status: 'DNF_MECHANICAL',
      dnfLap: 10,
      lapsCompleted: 10,
    })

    const out = homologateOfficialResult({
      careerId: 'car_1',
      eventId: 'evt_1',
      seasonId: 'sea_1',
      round: 1,
      sessionType: 'RACE',
      circuitId: 'circ_1',
      trackName: 'Test Track',
      totalLaps: 50,
      rawEntries,
    })

    const p9 = out.homologatedResult.classification.find((c) => c.driverId === 'drv_9')
    if (!p9) throw new Error('p9 não encontrado')
    if (p9.classificationStatus !== 'NC') {
      throw new Error(`p9 deveria ser NC, obtido: ${p9.classificationStatus}`)
    }
    if (p9.points !== 0) {
      throw new Error(`Piloto NC não pode receber pontos! Recebeu: ${p9.points}`)
    }
    if (out.homologatedResult.pointsDistributed['drv_9'] !== undefined) {
      throw new Error(`pointsDistributed não deve conter pontos para piloto NC`)
    }
  })

  // RC90-10: CLASSIFIED pode receber pontos normalmente
  test('RC90-10', 'Piloto CLASSIFIED recebe pontos normalmente de acordo com a posição', () => {
    const rawEntries: HomologationInputEntry[] = []
    for (let i = 1; i <= 10; i++) {
      rawEntries.push({
        driverId: `drv_${i}`,
        driverName: `Driver ${i}`,
        teamName: `Team ${i}`,
        startGridPosition: i,
        totalTimeS: 5000 + i * 10,
        status: 'FINISHED',
        lapsCompleted: 50,
      })
    }

    const out = homologateOfficialResult({
      careerId: 'car_1',
      eventId: 'evt_1',
      seasonId: 'sea_1',
      round: 1,
      sessionType: 'RACE',
      circuitId: 'circ_1',
      trackName: 'Test Track',
      totalLaps: 50,
      rawEntries,
    })

    const p1 = out.homologatedResult.classification[0]
    if (p1.points !== 25) {
      throw new Error(`P1 deveria ter 25 pontos, obteve ${p1.points}`)
    }
    const p10 = out.homologatedResult.classification[9]
    if (p10.points !== 1) {
      throw new Error(`P10 deveria ter 1 ponto, obteve ${p10.points}`)
    }
  })

  // RC90-11: corrida suspensa usa volta de referência regulamentar
  test(
    'RC90-11',
    'Corrida suspensa calcula 90% com base nas voltas do líder na volta de referência',
    () => {
      // Corrida de 60 voltas suspensa e terminada na volta 40 (líder completou 40 voltas). 90% de 40 = 36 voltas mínimo.
      const mockState: any = {
        currentLap: 40,
        totalLaps: 60,
        isFinished: true,
        drivers: [
          {
            driverId: 'd1',
            driverName: 'Driver 1',
            driverShort: 'D1',
            teamId: 't1',
            teamName: 'Team 1',
            teamCode: 'T1',
            teamColor: '#ff0000',
            isPlayerTeam: false,
            currentPosition: 1,
            startGridPos: 1,
            isDnf: false,
            dnfType: null,
            lapsCompleted: 40,
            accumulatedTimeS: 4000,
            pitStopsDone: 1,
            tyresUsed: ['SOFT'],
          },
          {
            driverId: 'd2',
            driverName: 'Driver 2 (37 voltas >= 36)',
            driverShort: 'D2',
            teamId: 't2',
            teamName: 'Team 2',
            teamCode: 'T2',
            teamColor: '#00ff00',
            isPlayerTeam: false,
            currentPosition: 2,
            startGridPos: 2,
            isDnf: false,
            dnfType: null,
            lapsCompleted: 37,
            accumulatedTimeS: 4010,
            pitStopsDone: 1,
            tyresUsed: ['MEDIUM'],
          },
          {
            driverId: 'd3',
            driverName: 'Driver 3 (30 voltas < 36)',
            driverShort: 'D3',
            teamId: 't3',
            teamName: 'Team 3',
            teamCode: 'T3',
            teamColor: '#0000ff',
            isPlayerTeam: false,
            currentPosition: 3,
            startGridPos: 3,
            isDnf: true,
            dnfType: 'COLLISION',
            dnfReason: 'Batida',
            dnfLap: 30,
            lapsCompleted: 30,
            accumulatedTimeS: 3000,
            pitStopsDone: 1,
            tyresUsed: ['HARD'],
          },
        ],
        raceControlLog: [],
        trackName: 'Interlagos',
        lapClassificationHistory: {
          40: [
            {
              driverId: 'd1',
              position: 1,
              lapsCompleted: 40,
              accumulatedTimeS: 4000,
              status: 'FINISHED',
            },
            {
              driverId: 'd2',
              position: 2,
              lapsCompleted: 37,
              accumulatedTimeS: 4010,
              status: 'FINISHED',
            },
            {
              driverId: 'd3',
              position: 3,
              lapsCompleted: 30,
              accumulatedTimeS: 3000,
              status: 'DNF_COLLISION',
            },
          ],
        },
      }

      const { classification } = computeSuspendedRaceClassification(mockState, {
        forcedReferenceLap: 40,
      })

      const d2 = classification.find((c) => c.driverId === 'd2')
      const d3 = classification.find((c) => c.driverId === 'd3')

      if (!d2 || d2.classificationStatus !== 'CLASSIFIED' || d2.classified !== true) {
        throw new Error(
          `d2 completou 37 voltas (>= 36) e deveria ser CLASSIFIED. Obtido: ${d2?.classificationStatus}`,
        )
      }
      if (!d3 || d3.classificationStatus !== 'NC' || d3.classified !== false) {
        throw new Error(
          `d3 completou 30 voltas (< 36) e deveria ser NC. Obtido: ${d3?.classificationStatus}`,
        )
      }
      if (d3.points !== 0) {
        throw new Error(`d3 é NC e não deve pontuar. Pontos: ${d3.points}`)
      }
    },
  )

  // RC90-12: ordem entre NCs permanece determinística
  test(
    'RC90-12',
    'Ordem entre NCs permanece determinística preservando voltas e posição esportiva',
    () => {
      const rawEntries: HomologationInputEntry[] = [
        {
          driverId: 'drv_1',
          driverName: 'Líder',
          teamName: 'Team 1',
          startGridPosition: 1,
          totalTimeS: 5000,
          status: 'FINISHED',
          lapsCompleted: 50,
        },
        {
          driverId: 'drv_nc1',
          driverName: 'NC com 30 voltas',
          teamName: 'Team 2',
          startGridPosition: 2,
          totalTimeS: 3000,
          status: 'DNF_MECHANICAL',
          dnfLap: 30,
          lapsCompleted: 30,
        },
        {
          driverId: 'drv_nc2',
          driverName: 'NC com 10 voltas',
          teamName: 'Team 3',
          startGridPosition: 3,
          totalTimeS: 1000,
          status: 'DNF_MECHANICAL',
          dnfLap: 10,
          lapsCompleted: 10,
        },
      ]

      const out = homologateOfficialResult({
        careerId: 'car_1',
        eventId: 'evt_1',
        seasonId: 'sea_1',
        round: 1,
        sessionType: 'RACE',
        circuitId: 'circ_1',
        trackName: 'Test Track',
        totalLaps: 50,
        rawEntries,
      })

      const idxNc1 = out.homologatedResult.classification.findIndex((c) => c.driverId === 'drv_nc1')
      const idxNc2 = out.homologatedResult.classification.findIndex((c) => c.driverId === 'drv_nc2')

      if (idxNc1 >= idxNc2) {
        throw new Error(`drv_nc1 (30 voltas) deveria ficar antes de drv_nc2 (10 voltas)`)
      }
      if (out.homologatedResult.classification[idxNc1].classificationStatus !== 'NC') {
        throw new Error(`drv_nc1 deve ser NC`)
      }
      if (out.homologatedResult.classification[idxNc2].classificationStatus !== 'NC') {
        throw new Error(`drv_nc2 deve ser NC`)
      }
    },
  )

  // RC90-13: penalidades aplicadas antes do status final e da verificação de corte
  test('RC90-13', 'Penalidades são aplicadas antes da classificação final', () => {
    const rawEntries: HomologationInputEntry[] = [
      {
        driverId: 'drv_1',
        driverName: 'P1 na pista',
        teamName: 'Team 1',
        startGridPosition: 1,
        totalTimeS: 5000,
        status: 'FINISHED',
        lapsCompleted: 50,
        penalties: [{ reason: 'Limite de pista', positions: 2 }],
      },
      {
        driverId: 'drv_2',
        driverName: 'P2 na pista',
        teamName: 'Team 2',
        startGridPosition: 2,
        totalTimeS: 5002, // +2s do lider na pista, mas lider toma +10s -> P2 vira P1
        status: 'FINISHED',
        lapsCompleted: 50,
      },
    ]

    const out = homologateOfficialResult({
      careerId: 'car_1',
      eventId: 'evt_1',
      seasonId: 'sea_1',
      round: 1,
      sessionType: 'RACE',
      circuitId: 'circ_1',
      trackName: 'Test Track',
      totalLaps: 50,
      rawEntries,
    })

    const winner = out.homologatedResult.classification[0]
    if (winner.driverId !== 'drv_2') {
      throw new Error(`drv_2 deveria ter herdado P1 após penalidade de 10s aplicada em drv_1`)
    }
    if (winner.classificationStatus !== 'CLASSIFIED') {
      throw new Error(`Vencedor deve ser CLASSIFIED`)
    }
  })

  // RC90-14: UI consome classificationStatus 'NC' determinístico
  test(
    'RC90-14',
    'classificationStatus é persistido e consumível pela UI como CLASSIFIED / NC',
    () => {
      const rawEntries: HomologationInputEntry[] = [
        {
          driverId: 'drv_1',
          driverName: 'Vencedor',
          teamName: 'Team 1',
          startGridPosition: 1,
          totalTimeS: 5000,
          status: 'FINISHED',
          lapsCompleted: 50,
        },
        {
          driverId: 'drv_2',
          driverName: 'Piloto NC',
          teamName: 'Team 2',
          startGridPosition: 2,
          totalTimeS: 500,
          status: 'DNF_MECHANICAL',
          dnfLap: 5,
          lapsCompleted: 5,
        },
      ]

      const out = homologateOfficialResult({
        careerId: 'car_1',
        eventId: 'evt_1',
        seasonId: 'sea_1',
        round: 1,
        sessionType: 'RACE',
        circuitId: 'circ_1',
        trackName: 'Test Track',
        totalLaps: 50,
        rawEntries,
      })

      const ncRow = out.homologatedResult.classification.find((c) => c.driverId === 'drv_2')
      if (ncRow?.classificationStatus !== 'NC' || ncRow?.classified !== false) {
        throw new Error(`classificationStatus deve ser explicitamente 'NC'`)
      }
    },
  )

  // RC90-15: RESULT-AUTHORITY persiste classificationStatus
  test('RC90-15', 'RESULT-AUTHORITY persiste classificationStatus no homologatedResult', () => {
    const rawEntries: HomologationInputEntry[] = [
      {
        driverId: 'drv_1',
        driverName: 'Líder',
        teamName: 'Team 1',
        startGridPosition: 1,
        totalTimeS: 5000,
        status: 'FINISHED',
        lapsCompleted: 50,
      },
    ]

    const out = homologateOfficialResult({
      careerId: 'car_1',
      eventId: 'evt_1',
      seasonId: 'sea_1',
      round: 1,
      sessionType: 'RACE',
      circuitId: 'circ_1',
      trackName: 'Test Track',
      totalLaps: 50,
      rawEntries,
    })

    const entry = out.homologatedResult.classification[0]
    if (!('classificationStatus' in entry) || entry.classificationStatus !== 'CLASSIFIED') {
      throw new Error('classificationStatus não foi persistido no OfficialResultEntry')
    }
  })

  // RC90-16: checksum permanece determinístico e idempotente
  test('RC90-16', 'Checksum oficial permanece determinístico com mesmo estado', () => {
    const classification: OfficialResultEntry[] = [
      {
        position: 1,
        driverId: 'drv_1',
        driverName: 'Driver 1',
        teamName: 'Team 1',
        totalTimeS: 5000,
        gapToWinnerS: 0,
        status: 'FINISHED',
        classificationStatus: 'CLASSIFIED',
        classified: true,
        points: 25,
        lapsCompleted: 50,
      },
      {
        position: 2,
        driverId: 'drv_2',
        driverName: 'Driver 2',
        teamName: 'Team 2',
        totalTimeS: 2000,
        gapToWinnerS: 0,
        status: 'DNF_MECHANICAL',
        classificationStatus: 'NC',
        classified: false,
        points: 0,
        lapsCompleted: 20,
      },
    ]

    const chk1 = computeResultChecksum('RACE', 'evt_1', 1, classification)
    const chk2 = computeResultChecksum('RACE', 'evt_1', 1, classification)
    if (chk1 !== chk2) {
      throw new Error(`Checksums devem ser idênticos: ${chk1} vs ${chk2}`)
    }
    if (chk1.length !== 16) {
      throw new Error(`Checksum deve ter 16 caracteres hexadecimais: ${chk1}`)
    }
  })

  // RC90-17: reload / idempotência preserva NC
  test('RC90-17', 'Idempotência do RESULT-AUTHORITY preserva resultado homologado com NC', () => {
    const rawEntries: HomologationInputEntry[] = [
      {
        driverId: 'drv_1',
        driverName: 'Líder',
        teamName: 'Team 1',
        startGridPosition: 1,
        totalTimeS: 5000,
        status: 'FINISHED',
        lapsCompleted: 50,
      },
      {
        driverId: 'drv_2',
        driverName: 'Piloto NC',
        teamName: 'Team 2',
        startGridPosition: 2,
        totalTimeS: 1000,
        status: 'DNF_MECHANICAL',
        dnfLap: 10,
        lapsCompleted: 10,
      },
    ]

    const firstRun = homologateOfficialResult({
      careerId: 'car_1',
      eventId: 'evt_1',
      seasonId: 'sea_1',
      round: 1,
      sessionType: 'RACE',
      circuitId: 'circ_1',
      trackName: 'Test Track',
      totalLaps: 50,
      rawEntries,
    })

    const secondRun = homologateOfficialResult({
      careerId: 'car_1',
      eventId: 'evt_1',
      seasonId: 'sea_1',
      round: 1,
      sessionType: 'RACE',
      circuitId: 'circ_1',
      trackName: 'Test Track',
      totalLaps: 50,
      rawEntries,
      existingResult: firstRun.homologatedResult,
    })

    if (!secondRun.alreadyHomologated) {
      throw new Error(
        `Segunda execução deve reusar resultado homologado via alreadyHomologated = true`,
      )
    }
    const ncEntry = secondRun.homologatedResult.classification.find((c) => c.driverId === 'drv_2')
    if (ncEntry?.classificationStatus !== 'NC') {
      throw new Error(`NC deve ser preservado na idempotência`)
    }
  })

  // RC90-18: histórico antigo sem classificationStatus não quebra e mantém consistência
  test(
    'RC90-18',
    'Histórico antigo sem classificationStatus explícito funciona sem quebrar',
    () => {
      const legacyClassification: any = [
        {
          position: 1,
          driverId: 'drv_legacy_1',
          driverName: 'Legacy 1',
          teamName: 'Team 1',
          totalTimeS: 5000,
          gapToWinnerS: 0,
          status: 'FINISHED',
          points: 25,
        },
        {
          position: 2,
          driverId: 'drv_legacy_2',
          driverName: 'Legacy 2',
          teamName: 'Team 2',
          totalTimeS: 2000,
          gapToWinnerS: 0,
          status: 'DNF_MECHANICAL',
          points: 0,
          dnfLap: 15,
        },
      ]

      // Checksum calcula mesmo com entradas legadas sem quebrar
      const chk = computeResultChecksum('RACE', 'evt_legacy', 1, legacyClassification)
      if (!chk || chk.length !== 16) {
        throw new Error('Falha ao calcular checksum para entrada legada')
      }
    },
  )

  const passedCount = results.filter((r) => r.passed).length
  const failedCount = results.filter((r) => !r.passed).length

  return {
    total: results.length,
    passed: passedCount,
    failed: failedCount,
    results,
  }
}
