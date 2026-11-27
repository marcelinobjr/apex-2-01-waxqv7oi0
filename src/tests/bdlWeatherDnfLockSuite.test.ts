/**
 * Suíte BUG-WEATHER-DNF-LOCK (BDL-01..11) — versão executável via vitest.
 *
 * O script scripts/run_bug_weather_dnf_lock_suite.mjs compila os módulos TS do
 * motor para CommonJS e roda em node puro (comando manual:
 *   node scripts/run_bug_weather_dnf_lock_suite.mjs
 * ). Este arquivo espelha os MESMOS cenários contra os módulos TS originais
 * (import direto), permitindo execução pelo runner de testes do projeto
 * (npx vitest run src/tests/bdlWeatherDnfLockSuite.test.ts) sem alterar o
 * package.json protegido.
 *
 * Regra do briefing: os ASSERTS são ajustados à resposta real do motor; a
 * lógica do motor nunca é alterada para satisfazer a suíte.
 */
import { describe, expect, it } from 'vitest'
import {
  reconcileSessionStateOnLoad,
  registerPlayerCommand,
} from '@/services/raceInteractiveEngine'
import {
  computeDecisionReconciliation,
  getBlockingDecision,
} from '@/services/raceDecisionReconciliation'
import type { InteractiveRaceSessionState } from '@/services/raceInteractiveModel'

function makeDriver(overrides: Record<string, unknown> = {}) {
  return {
    driverId: 'dapa',
    driverName: 'Andrea Papa',
    driverShort: 'APA',
    teamId: 'team_teste',
    teamName: 'Equipe Teste',
    teamCode: 'TES',
    teamColor: '#00aa00',
    isPlayerTeam: true,
    carIndex: 1,
    startGridPos: 1,
    currentPosition: 1,
    status: 'FINISHED',
    dnfLap: undefined,
    lap: 0,
    gapToLeaderS: 0,
    totalAccumulatedTimeS: 0,
    lapTimes: [],
    tyreCompound: 'MEDIUM',
    tyreWear: 10,
    fuelKg: 50,
    paceMode: 'BALANCED',
    pitStopsDone: 0,
    tyresUsed: [],
    fastestLapS: undefined,
    ...overrides,
  } as unknown as InteractiveRaceSessionState['drivers'][number]
}

function makeDecision(overrides: Record<string, unknown> = {}) {
  return {
    id: 'dec_weather_change_3',
    type: 'WEATHER_CHANGE',
    origin: 'RADIO_ORDER',
    driverId: 'dapa',
    driverName: 'Andrea Papa',
    driverShort: 'APA',
    carIndex: 1,
    lap: 3,
    title: 'Mudança climática detectada',
    description: 'Chuva na pista, avalie a troca.',
    reason: 'Condição climática alterada.',
    resolved: false,
    ...overrides,
  } as unknown as InteractiveRaceSessionState['pendingDecisions'][number]
}

function makeState(overrides: Record<string, unknown> = {}): InteractiveRaceSessionState {
  const d1 = overrides.driver1 || makeDriver()
  const d2 =
    overrides.driver2 || makeDriver({ driverId: 'dbor', driverShort: 'BOR', carIndex: 2 })
  return {
    careerId: 'car_teste',
    eventId: 'evt_teste',
    circuitId: 'CIR-0001',
    totalLaps: 10,
    currentSimulatedLap: 3,
    isFinished: false,
    isSprintRace: false,
    drivers: [d1, d2],
    pendingDecisions: overrides.pendingDecisions ?? [],
    commands: [],
    radioMessages: overrides.radioMessages ?? [],
    weatherState: {
      trackWaterLevel: 0.1,
      airTempC: 24,
      trackTempC: 30,
      precipitationState: 'DRIZZLE',
      trackWaterCondition: 'UMIDA',
      dryLineFormationPct: 80,
      trackWaterDepthMm: 0.1,
    },
    pitStopHistory: [],
    incidentsHistory: [],
    lapClassificationHistory: [],
    activeYellowFlags: [],
    ...overrides,
  } as unknown as InteractiveRaceSessionState
}

function cmd(driverId: string, decisionId: string, optionId: string) {
  return {
    careerId: 'car_teste',
    eventId: 'evt_teste',
    driverId,
    type: 'RESOLVE_DECISION' as const,
    createdLap: 3,
    targetLap: 4,
    params: { decisionId, decisionOptionId: optionId },
  }
}

describe('BUG-WEATHER-DNF-LOCK (BDL-01..11) — lógica real do motor', () => {
  it('BDL-01: Carro 1 DNF — decisão de BOR bloqueia; a de APA é encerrada no carregamento', () => {
    // a) decisão de BOR (ativo) é válida
    const st = makeState({
      driver1: makeDriver({ status: 'DNF_MECHANICAL', dnfLap: 2 }),
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_1', driverId: 'dbor', driverShort: 'BOR', carIndex: 2 }),
      ],
    })
    expect(getBlockingDecision(st)?.driverId).toBe('dbor')

    // b) carregamento encerra a decisão de APA (DNF)
    const st2 = makeState({
      driver1: makeDriver({ status: 'DNF_MECHANICAL', dnfLap: 2 }),
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_apa', driverId: 'dapa', driverShort: 'APA' }),
      ],
    })
    const rec = reconcileSessionStateOnLoad(st2)
    const apaDec = rec.pendingDecisions.find((p) => p.id === 'dec_wc_apa')
    expect(apaDec?.resolved).toBe(true)
    expect(apaDec?.chosenOptionId).toBe('AUTO_CLOSED_DNF')

    // c) idempotência (sem rádio duplicado)
    const before = rec.radioMessages.length
    const rec2 = reconcileSessionStateOnLoad(rec)
    expect(rec2).toBe(rec)
    expect(rec2.radioMessages.length).toBe(before)

    // d) decisão de BOR (ativo) não é encerrada pelo carregamento
    const st3 = makeState({
      driver1: makeDriver({ status: 'DNF_MECHANICAL', dnfLap: 2 }),
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_bor', driverId: 'dbor', driverShort: 'BOR', carIndex: 2 }),
      ],
    })
    const rec3 = reconcileSessionStateOnLoad(st3)
    expect(rec3.pendingDecisions.find((p) => p.id === 'dec_wc_bor')?.resolved).toBe(false)
  })

  it('BDL-02: Carro 2 DNF — decisão de APA permanece; RESOLVE_DECISION de DNF encerra sem pit', () => {
    const dnfBor = makeDriver({
      driverId: 'dbor',
      driverShort: 'BOR',
      carIndex: 2,
      status: 'DNF_COLLISION',
      dnfLap: 3,
    })
    const st = makeState({
      driver2: dnfBor,
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_a', driverId: 'dapa', driverShort: 'APA' }),
        makeDecision({ id: 'dec_wc_b', driverId: 'dbor', driverShort: 'BOR', carIndex: 2 }),
      ],
    })
    expect(getBlockingDecision(st)?.id).toBe('dec_wc_a')
    const rec = reconcileSessionStateOnLoad(st)
    expect(rec.pendingDecisions.find((p) => p.id === 'dec_wc_a')?.resolved).toBe(false)
    expect(rec.pendingDecisions.find((p) => p.id === 'dec_wc_b')?.resolved).toBe(true)
    expect(rec.pendingDecisions.find((p) => p.id === 'dec_wc_b')?.chosenOptionId).toBe(
      'AUTO_CLOSED_DNF',
    )

    // RESOLVE_DECISION de piloto DNF: encerra decisão (AUTO_CLOSED_DNF), sem pit
    const st2 = makeState({
      driver2: dnfBor,
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_b2', driverId: 'dbor', driverShort: 'BOR', carIndex: 2 }),
      ],
    })
    const reg = registerPlayerCommand(st2, cmd('dbor', 'dec_wc_b2', 'opt_box'))
    expect(reg.error).toBeUndefined()
    const b2 = reg.state?.pendingDecisions.find((p) => p.id === 'dec_wc_b2')
    expect(b2?.resolved).toBe(true)
    expect(b2?.chosenOptionId).toBe('AUTO_CLOSED_DNF')
  })

  it('BDL-03: ambos ativos — bloqueio individual por carro, transferência correta', () => {
    const st = makeState({
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_a', driverId: 'dapa', driverShort: 'APA' }),
        makeDecision({ id: 'dec_wc_b', driverId: 'dbor', driverShort: 'BOR', carIndex: 2 }),
      ],
    })
    expect(getBlockingDecision(st)?.id).toBe('dec_wc_a')
    const reg = registerPlayerCommand(st, cmd('dapa', 'dec_wc_a', 'opt_stay'))
    expect(getBlockingDecision(reg.state)?.id).toBe('dec_wc_b')
  })

  it('BDL-04: ambos DNF — nenhum bloqueio; carregamento encerra todas', () => {
    const st = makeState({
      driver1: makeDriver({ status: 'DNF_MECHANICAL', dnfLap: 2 }),
      driver2: makeDriver({
        driverId: 'dbor',
        driverShort: 'BOR',
        carIndex: 2,
        status: 'DNF_COLLISION',
        dnfLap: 2,
      }),
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_a', driverId: 'dapa', driverShort: 'APA' }),
        makeDecision({ id: 'dec_wc_b', driverId: 'dbor', driverShort: 'BOR', carIndex: 2 }),
      ],
    })
    expect(getBlockingDecision(st)).toBeNull()
    const rec = reconcileSessionStateOnLoad(st)
    expect(rec.pendingDecisions.every((p) => p.resolved)).toBe(true)
  })

  it('BDL-05: abandono com decisão pendente — encerrada com rádio informativo', () => {
    const st = makeState({
      currentSimulatedLap: 1,
      pendingDecisions: [makeDecision({ id: 'dec_wc_apa', driverId: 'dapa', driverShort: 'APA' })],
    })
    const rec = reconcileSessionStateOnLoad(st)
    const apaDec = rec.pendingDecisions.find((p) => p.id === 'dec_wc_apa')
    expect(apaDec?.resolved).toBe(true)
    expect(rec.radioMessages.some((m) => m.id === 'rad_reconcile_dec_wc_apa')).toBe(true)
  })

  it('BDL-06: pit programado de abandonado é cancelado; BDL-08 idempotência', () => {
    const st2 = makeState({
      driver1: makeDriver({
        status: 'DNF_MECHANICAL',
        dnfLap: 2,
        pendingPitStop: { lap: 4, compound: 'SOFT' } as never,
      }),
    })
    const rec2 = computeDecisionReconciliation(st2)
    expect(rec2.changed).toBe(true)
    expect(rec2.drivers.find((d) => d.driverId === 'dapa')?.pendingPitStop).toBeUndefined()

    const rec2b = computeDecisionReconciliation({ ...st2, drivers: rec2.drivers })
    expect(rec2b.changed).toBe(false)
    expect(rec2b.radioMessages.length).toBe(0)
  })

  it('BDL-08b: comando operacional de carro DNF continua rejeitado', () => {
    const st3 = makeState({
      driver1: makeDriver({ status: 'DNF_MECHANICAL', dnfLap: 2 }),
      pendingDecisions: [],
    })
    const reg3 = registerPlayerCommand(st3, {
      careerId: 'car_teste',
      eventId: 'evt_teste',
      driverId: 'dapa',
      type: 'SET_PACE',
      createdLap: 3,
      targetLap: 3,
      params: { paceMode: 'AGGRESSIVE' },
    })
    expect(reg3.error).toBeTruthy()
  })

  it('BDL-07: save retomado com decisão inválida — APA encerrada, BOR permanece', () => {
    const st = makeState({
      driver1: makeDriver({ status: 'DNF_MECHANICAL', dnfLap: 2 }),
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_apa', driverId: 'dapa', driverShort: 'APA' }),
        makeDecision({ id: 'dec_wc_bor', driverId: 'dbor', driverShort: 'BOR', carIndex: 2 }),
      ],
      lapClassificationHistory: [],
      pitStopHistory: [],
    })
    const rec = reconcileSessionStateOnLoad(st)
    expect(rec.pendingDecisions.find((p) => p.id === 'dec_wc_apa')?.resolved).toBe(true)
    expect(rec.pendingDecisions.find((p) => p.id === 'dec_wc_bor')?.resolved).toBe(false)
  })

  it('BDL-09a/b/c: comandos do box (BOX_NOW / DELAY_ONE_LAP / CANCEL_OR_REJECT) para piloto ativo', () => {
    const mkActive = () =>
      makeState({
        pendingDecisions: [makeDecision({ id: 'dec_wc_x', driverId: 'dapa', driverShort: 'APA' })],
      })
    for (const optionId of ['BOX_NOW', 'DELAY_ONE_LAP', 'CANCEL_OR_REJECT']) {
      const reg = registerPlayerCommand(mkActive(), cmd('dapa', 'dec_wc_x', optionId))
      expect(reg.error, `opção ${optionId}`).toBeUndefined()
      expect(
        reg.state?.pendingDecisions.find((p) => p.id === 'dec_wc_x')?.resolved,
        `opção ${optionId}`,
      ).toBe(true)
    }
  })

  it('BDL-09d: comando atrasado para decisão já encerrada — no-op; outro carro intocado', () => {
    const st = makeState({
      pendingDecisions: [
        makeDecision({
          id: 'dec_wc_x',
          driverId: 'dapa',
          driverShort: 'APA',
          resolved: true,
          resolvedAt: new Date().toISOString(),
          chosenOptionId: 'CANCEL_OR_REJECT',
        }),
      ],
    })
    const late = registerPlayerCommand(st, cmd('dapa', 'dec_wc_x', 'BOX_NOW'))
    const otherDriverUntouched =
      late.state?.drivers.find((d) => d.driverId === 'dbor')?.pendingPitStop === undefined
    expect(Boolean(late.error) || otherDriverUntouched).toBe(true)
    expect(late.state?.drivers.find((d) => d.driverId === 'dbor')?.pendingPitStop).toBeUndefined()
  })

  it('BDL-10: decisão de ativo bloqueia; de DNF e de prova finalizada não bloqueiam', () => {
    const stValid = makeState({
      pendingDecisions: [makeDecision({ id: 'dec_wc_a', driverId: 'dapa', driverShort: 'APA' })],
    })
    expect(getBlockingDecision(stValid)).not.toBeNull()

    const stDnf = makeState({
      driver1: makeDriver({ status: 'DNF_MECHANICAL', dnfLap: 2 }),
      pendingDecisions: [makeDecision({ id: 'dec_wc_a', driverId: 'dapa', driverShort: 'APA' })],
    })
    expect(getBlockingDecision(stDnf)).toBeNull()

    const stFinished = makeState({
      isFinished: true,
      pendingDecisions: [makeDecision({ id: 'dec_wc_a', driverId: 'dapa', driverShort: 'APA' })],
    })
    expect(getBlockingDecision(stFinished)).toBeNull()
  })

  it('BDL-11: prova finalizada — decisão pendente reconciliada; re-reconciliar é no-op', () => {
    const st = makeState({
      driver1: makeDriver({ status: 'FINISHED' }),
      driver2: makeDriver({
        driverId: 'dbor',
        driverShort: 'BOR',
        carIndex: 2,
        status: 'DNF_MECHANICAL',
        dnfLap: 3,
      }),
      pendingDecisions: [makeDecision({ id: 'dec_wc_apa', driverId: 'dapa', driverShort: 'APA' })],
      isFinished: true,
      currentSimulatedLap: 10,
    })
    const rec = reconcileSessionStateOnLoad(st)
    expect(rec.pendingDecisions.find((p) => p.id === 'dec_wc_apa')?.resolved).toBe(true)
    expect(reconcileSessionStateOnLoad(rec)).toBe(rec)
  })
})
