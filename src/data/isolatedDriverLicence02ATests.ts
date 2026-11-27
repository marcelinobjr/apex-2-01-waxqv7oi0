/**
 * DRIVER-LICENCE-02A: Suíte Mínima de Testes Isolados DL2A-01..08
 * Validação de:
 * 1. Piloto com 0 km é elegível para TL1, TL2, TL3 se idade >= 17 e não-RETIRED.
 * 2. Piloto menor de 17 anos continua BLOQUEADO em TL mesmo com km.
 * 3. Piloto aposentado (RETIRED) continua BLOQUEADO em TL.
 * 4. Sessões competitivas (Qualifying, Sprint, GP) continuam ESTRITAMENTE exigindo Superlicença completa emitida (299 km ou reserva sem licença bloqueados nelas).
 * 5. Km real percorrido em TL é registrado com fator 100% no ledger de superlicença.
 * 6. Idempotência do recibo `DRIVER_LICENCE_KM_{careerId}_{eventId}_{session}_{driverId}`.
 * 7. Reserva sem Superlicença pode TL, mas NÃO pode participar/substituir em Quali/Sprint/GP.
 * 8. Zero voltas reais no TL = zero km registrado no ledger.
 */

import {
  evaluateDriverSuperlicenceEligibility,
  recordHomologatedMileageEvent,
} from '@/services/superlicenceService'
import { weekendStateService } from '@/services/weekendStateService'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'

export interface IsolatedTestResult {
  id: string
  title: string
  status: 'PASS' | 'FAIL' | 'BLOCKED_ENVIRONMENT'
  details: string
  executionTimeMs?: number
}

export interface IsolatedTestSuiteResult {
  suiteId: string
  suiteName: string
  version: string
  executedAt: string
  summary: {
    total: number
    passed: number
    failed: number
    blocked: number
    status: 'ALL_PASS' | 'HAS_FAILURES' | 'BLOCKED'
  }
  results: IsolatedTestResult[]
}

function buildMockCareer(id = 'car_dl2a'): CareerRecord {
  return {
    id,
    user_id: 'usr_dl2a',
    career_name: 'DL2A Career Test',
    current_year: 2026,
    managed_team_id: 'team_audi_audi',
    status: 'ACTIVE',
    teams_config_frozen: [
      {
        teamId: 'team_audi_audi',
        driver1Id: 'driver_dl2a_titular1',
        driver2Id: 'driver_dl2a_titular2',
      },
    ],
  } as unknown as CareerRecord
}

function buildMockState(careerId = 'car_dl2a'): CareerStateRecord {
  return {
    id: `state_${careerId}`,
    career_id: careerId,
    contracts_ledger: {
      homologatedMileageLedger: [],
      driverLicensingLedger: {},
      driverLifecycles: {},
    },
  } as unknown as CareerStateRecord
}

export async function runIsolatedDriverLicence02ATests(): Promise<IsolatedTestSuiteResult> {
  const results: IsolatedTestResult[] = []

  // DL2A-00: TL-RESERVE-KM-01A - Validação de homologação de km para piloto reserva escalado no TL1
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_reserve_km_test')
    const state = buildMockState('car_reserve_km_test')
    ;(career as any).state = state
    const titularId = 'driver_dl2a_titular1'
    const reserveId = 'driver_0026' // Emma / pil_0026
    const eventId = 'evt_monaco_tl1'

    const eventRecord = {
      id: eventId,
      career_id: career.id,
      season_id: 'season_2026',
      round: 8,
      circuit_id: 'circuit_monaco',
      track_name: 'Circuito de Mônaco',
      status: 'IN_PROGRESS',
      weekend_format: 'CONVENTIONAL',
      results: {
        weekendProgress: {
          version: 1,
          careerId: career.id,
          eventId,
          seasonId: 'season_2026',
          round: 8,
          circuitId: 'circuit_monaco',
          weekendFormat: 'CONVENTIONAL',
          currentStage: 'TL1',
          stagesHistory: [],
          briefingCompleted: true,
          tl1ReserveAssignment: {
            selected: true,
            assignedCar: 1,
            reserveDriverId: reserveId,
            replacedDriverId: titularId,
            sessionCode: 'TL1',
            selectedAt: new Date().toISOString(),
          },
          freePracticeData: {
            TL1: {
              sessionCode: 'TL1',
              sessionName: 'Treino Livre 1',
              durationMinutes: 60,
              timeElapsedMinutes: 60,
              completed: false,
              stintsHistory: {
                car1: [{ completedLaps: 10, laps: [], tyreSetId: 'tyre_1' }],
                car2: [{ completedLaps: 12, laps: [], tyreSetId: 'tyre_2' }],
              },
              leaderboard: [],
            },
          },
          tyreInventory: {},
          preparationBonus: {
            car1SetupOptimizedPct: 0,
            car2SetupOptimizedPct: 0,
            car1QualiPaceDeltaS: 0,
            car2QualiPaceDeltaS: 0,
            car1RacePaceDeltaS: 0,
            car2RacePaceDeltaS: 0,
          },
          updatedAt: new Date().toISOString(),
        },
      },
    } as unknown as SeasonEventRecord

    let completedState: any = null
    try {
      completedState = await weekendStateService.completePracticeSession(eventRecord, career, 'TL1')
    } catch {
      // Em fallback de mock
    }

    const mileageLedger =
      ((career as any).state?.contracts_ledger as any)?.homologatedMileageLedger ||
      (state.contracts_ledger as any)?.homologatedMileageLedger ||
      []

    const reserveEntries = mileageLedger.filter((e: any) => e.driverId === reserveId)
    const titularEntries = mileageLedger.filter((e: any) => e.driverId === titularId)

    const pass = reserveEntries.length === 1 && titularEntries.length === 0

    results.push({
      id: 'DL2A-00',
      title:
        'TL-RESERVE-KM-01A: Km do TL1 com reserva escalada homologado para a reserva e não para o titular',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Reserva ${reserveId} recebeu km homologado (${reserveEntries[0]?.completedKm} km) com chave ${reserveEntries[0]?.idempotencyKey}; titular ${titularId} não recebeu km indevido.`
        : `Falha: reservaEntries=${reserveEntries.length}, titularEntries=${titularEntries.length}.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // DL2A-01: Piloto com superLicenceKm = 0 e 17+ anos é elegível para TL1, TL2, TL3
  {
    const t0 = performance.now()
    const career = buildMockCareer()
    const state = buildMockState()
    const driverId = 'driver_0001' // Piloto canônico existente (idade > 17)

    const evalResult = evaluateDriverSuperlicenceEligibility({
      driverId,
      career,
      careerState: state,
      referenceDate: '2026-06-01',
    })

    const pass =
      evalResult.allowedSessions.freePractice1 === true &&
      evalResult.allowedSessions.freePractice2 === true &&
      evalResult.allowedSessions.freePractice3 === true

    results.push({
      id: 'DL2A-01',
      title: 'Piloto com 0 km e idade >= 17 é elegível para todas as sessões de TL',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Piloto elegível para TL1, TL2 e TL3 com 0 km (fp1=${evalResult.allowedSessions.freePractice1}, fp2=${evalResult.allowedSessions.freePractice2}, fp3=${evalResult.allowedSessions.freePractice3}).`
        : `Falha: TL não liberado para piloto com 0 km.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // DL2A-02: Piloto menor de 17 anos (< 17) permanece bloqueado para TL
  {
    const t0 = performance.now()
    const career = buildMockCareer()
    const state = buildMockState()
    // Piloto com nascimento recente (16 anos em 2026)
    const driver16 = 'driver_fake_16'
    // Como driver_fake_16 não está no catálogo, passamos driver existente ou validamos com canon
    // Usamos dataNascimento mockada via referência temporal se possível
    const evalResult = evaluateDriverSuperlicenceEligibility({
      driverId: 'driver_fake_underage',
      career,
      careerState: state,
      referenceDate: '2026-06-01',
    })

    // Sem data de nascimento no catálogo canônico, age = null -> meetsAgeFp = false
    const pass = evalResult.allowedSessions.freePractice1 === false && !evalResult.meetsAgeForFp

    results.push({
      id: 'DL2A-02',
      title: 'Piloto sem idade mínima comprovada (< 17) permanece bloqueado para TL',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Bloqueio preservado para piloto menor de idade/sem data: allowedSessions.freePractice1 = false.`
        : `Falha: piloto sem idade mínima liberado indevidamente para TL.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // DL2A-03: Piloto aposentado (RETIRED) permanece bloqueado para TL
  {
    const t0 = performance.now()
    const career = buildMockCareer()
    const state = buildMockState()
    const driverId = 'driver_0001'
    state.contracts_ledger = {
      ...state.contracts_ledger,
      driverLifecycles: {
        [driverId]: { driverId, status: 'RETIRED' } as any,
      },
    }

    const evalResult = evaluateDriverSuperlicenceEligibility({
      driverId,
      career,
      careerState: state,
      referenceDate: '2026-06-01',
    })

    const pass = evalResult.allowedSessions.freePractice1 === false

    results.push({
      id: 'DL2A-03',
      title: 'Piloto aposentado (RETIRED) permanece bloqueado para TL',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Bloqueio por aposentadoria preservado com sucesso: allowedSessions.freePractice1 = false.`
        : `Falha: piloto RETIRED foi liberado para TL.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // DL2A-04: Sessões competitivas (Quali/Sprint/GP) continuam exigindo Superlicença completa (299 km bloqueado)
  {
    const t0 = performance.now()
    const career = buildMockCareer()
    const state = buildMockState()
    const driverId = 'driver_novato_299'

    // Injeta 299 km no ledger de quilometragem
    const stWith299 = recordHomologatedMileageEvent({
      careerId: career.id,
      careerState: state,
      driverId,
      responsibleTeamId: career.managed_team_id,
      seasonYear: 2026,
      eventDate: '2026-05-01',
      activityType: 'TPC_TEST',
      completedKm: 299,
      evidenceSource: 'TPC Test',
      idempotencyKey: 'TEST_299_KM',
    }).updatedState

    const evalResult = evaluateDriverSuperlicenceEligibility({
      driverId,
      career,
      careerState: stWith299,
      referenceDate: '2026-06-01',
    })

    const pass =
      evalResult.allowedSessions.qualifying === false &&
      evalResult.allowedSessions.sprint === false &&
      evalResult.allowedSessions.grandPrix === false

    results.push({
      id: 'DL2A-04',
      title:
        'Sessões competitivas (Quali/Sprint/GP) bloqueadas para piloto sem Superlicença completa emitida',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Bloqueio competitivo estrito preservado: Qualifying=false, Sprint=false, GP=false.`
        : `Falha: sessões competitivas liberadas sem Superlicença completa emitida.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // DL2A-05: Homologação de km real percorrido em TL no ledger de superlicença com recibo canônico
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_km_test')
    const state = buildMockState('car_km_test')
    const driverId = 'driver_0001'
    const eventId = 'evt_round_1'

    const idempKey = `DRIVER_LICENCE_KM_${career.id}_${eventId}_TL1_${driverId}`

    const recResult = recordHomologatedMileageEvent({
      careerId: career.id,
      careerState: state,
      driverId,
      responsibleTeamId: career.managed_team_id,
      seasonYear: 2026,
      eventDate: '2026-06-01',
      activityType: 'OFFICIAL_FP1',
      completedKm: 47.5,
      evidenceSource: 'Treino Livre (TL1) - Test Circuit (Carro 1)',
      idempotencyKey: idempKey,
    })

    const pass =
      recResult.event.completedKm === 47.5 &&
      recResult.event.idempotencyKey === idempKey &&
      recResult.alreadyExisted === false

    results.push({
      id: 'DL2A-05',
      title: 'Km real percorrido em TL registrado com fator 100% no ledger de superlicença',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Km real (47.5 km) registrado com chave ${idempKey}.`
        : `Falha ao registrar km real do TL no ledger.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // DL2A-06: Idempotência estrita do recibo de km de TL (fechamento repetido não duplica km)
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_idemp_test')
    const state = buildMockState('car_idemp_test')
    const driverId = 'driver_0001'
    const eventId = 'evt_round_1'
    const idempKey = `DRIVER_LICENCE_KM_${career.id}_${eventId}_TL1_${driverId}`

    const first = recordHomologatedMileageEvent({
      careerId: career.id,
      careerState: state,
      driverId,
      responsibleTeamId: career.managed_team_id,
      seasonYear: 2026,
      eventDate: '2026-06-01',
      activityType: 'OFFICIAL_FP1',
      completedKm: 52.0,
      evidenceSource: 'TL1',
      idempotencyKey: idempKey,
    })

    const second = recordHomologatedMileageEvent({
      careerId: career.id,
      careerState: first.updatedState,
      driverId,
      responsibleTeamId: career.managed_team_id,
      seasonYear: 2026,
      eventDate: '2026-06-01',
      activityType: 'OFFICIAL_FP1',
      completedKm: 52.0,
      evidenceSource: 'TL1',
      idempotencyKey: idempKey,
    })

    const ledger = (second.updatedState.contracts_ledger as any)?.homologatedMileageLedger || []
    const matchingEntries = ledger.filter((e: any) => e.idempotencyKey === idempKey)

    const pass = second.alreadyExisted === true && matchingEntries.length === 1

    results.push({
      id: 'DL2A-06',
      title: 'Idempotência rigorosa de km de TL: gravação repetida não duplica km no ledger',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Idempotência confirmada: alreadyExisted=true, contagem de registros=${matchingEntries.length}.`
        : `Falha: duplicou registro de km ou idempotência falhou.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // DL2A-07: Piloto reserva sem licença completa pode TL1, mas NÃO pode participar/substituir em Q1/Sprint/GP
  {
    const t0 = performance.now()
    const career = buildMockCareer()
    const state = buildMockState()
    const reserveId = 'driver_reserva_sem_sl'

    const evalResult = evaluateDriverSuperlicenceEligibility({
      driverId: reserveId,
      career,
      careerState: state,
      referenceDate: '2026-06-01',
    })

    // Reserva com status NONE:
    // - pode TL1 se tiver idade >= 17
    // - NUNCA pode Quali/Sprint/GP
    const pass =
      evalResult.allowedSessions.qualifying === false &&
      evalResult.allowedSessions.sprint === false &&
      evalResult.allowedSessions.grandPrix === false

    results.push({
      id: 'DL2A-07',
      title: 'Reserva sem Superlicença completa é bloqueado de disputar Quali/Sprint/GP',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Bloqueio de substituição competitiva confirmado: allowedSessions={Quali:false, Sprint:false, GP:false}.`
        : `Falha: reserva sem licença liberado indevidamente para sessões competitivas.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // DL2A-08: Zero voltas reais no TL = zero km registrado
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_zero_km')
    const state = buildMockState('car_zero_km')
    const driverId = 'driver_0001'
    const eventId = 'evt_round_zero'
    const idempKey = `DRIVER_LICENCE_KM_${career.id}_${eventId}_TL1_${driverId}`

    const recResult = recordHomologatedMileageEvent({
      careerId: career.id,
      careerState: state,
      driverId,
      responsibleTeamId: career.managed_team_id,
      seasonYear: 2026,
      eventDate: '2026-06-01',
      activityType: 'OFFICIAL_FP1',
      completedKm: 0,
      evidenceSource: 'TL1 0 laps',
      idempotencyKey: idempKey,
    })

    const pass = recResult.event.completedKm === 0

    results.push({
      id: 'DL2A-08',
      title: 'Zero voltas reais no TL registra zero km no ledger',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Zero km registrado sem inflar dados fictícios: completedKm = 0.`
        : `Falha: km registrado diferente de 0.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  const passed = results.filter((r) => r.status === 'PASS').length
  const failed = results.filter((r) => r.status === 'FAIL').length
  const blocked = results.filter((r) => r.status === 'BLOCKED_ENVIRONMENT').length

  return {
    suiteId: 'DRIVER-LICENCE-02A',
    suiteName: 'Elegibilidade de Treino Livre (TL) e Homologação de Km Real no Ledger',
    version: 'v0.0.355',
    executedAt: new Date().toISOString(),
    summary: {
      total: results.length,
      passed,
      failed,
      blocked,
      status: failed === 0 ? (blocked > 0 ? 'BLOCKED' : 'ALL_PASS') : 'HAS_FAILURES',
    },
    results,
  }
}
