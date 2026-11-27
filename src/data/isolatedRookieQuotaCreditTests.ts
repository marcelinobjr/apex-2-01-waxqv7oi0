/**
 * ROOKIE-QUOTA-CREDIT-01: Suíte de Testes Isolados RQC-01..14
 *
 * Validação de:
 * (01) Reserva efetiva escalada no TL1 recebe crédito de cota
 * (02) Titular escalado que não pilotou NÃO recebe crédito
 * (03) Cenário Barcelona: reconhece Emma (pil_0026) retroativamente (mock com assignment persistida + stints com titular)
 * (04) Card 0/2 -> 1/2 no Carro 1 com a resolução do piloto efetivo
 * (05) Km homologados no ledger servem de fallback se sem stints com voltas
 * (06) Assignment + stint + ledger não geram crédito triplo (deduplicação por etapa)
 * (07) Titular que realmente pilotou é avaliado normalmente
 * (08) Piloto inelegível (idade ou titular) não recebe só por pilotar
 * (09) calculateTeamRookieQuotaSummary usa fonte efetiva
 * (10) settleSeasonRookieQuotaFine usa o mesmo resultado
 * (11) 1/2 cumprido no Carro 1 -> multa recalculada (3 pendências × 100k = 300k)
 * (12) 2/2 cumprido em ambos os carros -> multa zero (US$ 0)
 * (13) Save / reload não duplica créditos
 * (14) Eventos antigos recalculados sem reprocessar sessão (idempotência e recálculo dinâmico)
 */

import {
  extractRookieParticipationsFromEvent,
  calculateTeamRookieQuotaSummary,
  settleSeasonRookieQuotaFine,
} from '@/services/rookieQuotaService'
import { CANONICAL_ROOKIE_CONFIG } from '@/services/rookieQuotaConfigService'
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

function buildMockCareer(id = 'car_rqc'): CareerRecord {
  return {
    id,
    user_id: 'usr_rqc',
    career_name: 'Rookie Quota Test Career',
    current_year: 2026,
    managed_team_id: 'team_audi_audi',
    status: 'ACTIVE',
    rookie_fp_fine_usd: 100000,
    rookie_max_age: 25,
    teams_config_frozen: [
      {
        teamId: 'team_audi_audi',
        driver1Id: 'driver_0009', // Gabriel Bortoleto (titular)
        driver2Id: 'driver_0008', // Nico Hulkenberg (titular)
      },
    ],
  } as unknown as CareerRecord
}

function buildMockState(careerId = 'car_rqc'): CareerStateRecord {
  return {
    id: `state_${careerId}`,
    career_id: careerId,
    cash_balance: 10000000,
    reserved_cash: 0,
    contracts_ledger: {
      driver1: { driverId: 'driver_0009' },
      driver2: { driverId: 'driver_0008' },
      homologatedMileageLedger: [],
      driverLicensingLedger: {},
      debts: [],
    },
  } as unknown as CareerStateRecord
}

export async function runIsolatedRookieQuotaCreditTests(): Promise<IsolatedTestSuiteResult> {
  const results: IsolatedTestResult[] = []

  // RQC-01: Reserva efetiva recebe crédito de novato no TL1
  {
    const t0 = performance.now()
    const career = buildMockCareer()
    const state = buildMockState()
    const reserveId = 'driver_0026' // Emma (novata elegível)
    const titularId = 'driver_0009' // Bortoleto (titular)

    const eventRecord = {
      id: 'evt_rqc_01',
      career_id: career.id,
      season_id: 'season_2026',
      round: 1,
      circuit_id: 'circuit_bahrain',
      track_name: 'Bahrein',
      status: 'IN_PROGRESS',
      results: {
        weekendProgress: {
          currentStage: 'TL2',
          tl1ReserveAssignment: {
            selected: true,
            assignedCar: 1,
            reserveDriverId: reserveId,
            replacedDriverId: titularId,
            sessionCode: 'TL1',
          },
          freePracticeData: {
            TL1: {
              sessionCode: 'TL1',
              completed: true,
              stintsHistory: {
                car1: [{ completedLaps: 15, driverId: titularId, laps: [] }],
                car2: [{ completedLaps: 18, driverId: 'driver_0008', laps: [] }],
              },
            },
          },
        },
      },
    } as unknown as SeasonEventRecord

    const credits = extractRookieParticipationsFromEvent({
      event: eventRecord,
      career,
      careerState: state,
      rookieMaxAge: 25,
    })

    const c1Credit = credits.find((c) => c.carIndex === 1)
    const pass = Boolean(
      c1Credit && (c1Credit.driverId === reserveId || c1Credit.driverId === 'pil_0026'),
    )

    results.push({
      id: 'RQC-01',
      title: 'Reserva efetiva recebe crédito de novato no TL1 sobrepondo titular dos stints',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Crédito concedido corretamente à reserva (${c1Credit?.driverName} / ${c1Credit?.driverId}).`
        : `Falha: crédito não concedido à reserva. Encontrado: ${JSON.stringify(credits)}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-02: Titular escalado que não pilotou NÃO recebe crédito
  {
    const t0 = performance.now()
    const career = buildMockCareer()
    const state = buildMockState()
    const reserveId = 'driver_0026'
    const titularId = 'driver_0009'

    const eventRecord = {
      id: 'evt_rqc_02',
      career_id: career.id,
      season_id: 'season_2026',
      round: 1,
      circuit_id: 'circuit_bahrain',
      track_name: 'Bahrein',
      status: 'IN_PROGRESS',
      results: {
        weekendProgress: {
          tl1ReserveAssignment: {
            selected: true,
            assignedCar: 1,
            reserveDriverId: reserveId,
            replacedDriverId: titularId,
            sessionCode: 'TL1',
          },
          freePracticeData: {
            TL1: {
              sessionCode: 'TL1',
              completed: true,
              stintsHistory: {
                car1: [{ completedLaps: 15, driverId: titularId, laps: [] }],
              },
            },
          },
        },
      },
    } as unknown as SeasonEventRecord

    const credits = extractRookieParticipationsFromEvent({
      event: eventRecord,
      career,
      careerState: state,
      rookieMaxAge: 25,
    })

    const titularCredit = credits.find((c) => c.driverId === titularId || c.driverId === 'pil_0009')
    const pass = !titularCredit

    results.push({
      id: 'RQC-02',
      title: 'Titular escalado que não pilotou NÃO recebe crédito de cota',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? 'Titular Bortoleto não recebeu crédito indevido.'
        : `Falha: titular recebeu crédito indevidamente: ${JSON.stringify(titularCredit)}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-03: Cenário Barcelona - reconhece Emma (pil_0026) retroativamente
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_bcn')
    const state = buildMockState('car_bcn')
    state.contracts_ledger!.homologatedMileageLedger = [
      {
        id: 'km_bcn_1',
        idempotencyKey: 'DRIVER_LICENCE_KM_car_bcn_evt_bcn_TL1_pil_0026',
        driverId: 'pil_0026',
        completedKm: 195.6,
        isHomologated: true,
      } as any,
    ]

    const eventRecord = {
      id: 'evt_bcn',
      career_id: career.id,
      season_id: 'season_2026',
      round: 5,
      circuit_id: 'circuit_catalunya',
      track_name: 'Barcelona',
      status: 'COMPLETED',
      results: {
        weekendProgress: {
          currentStage: 'Completed',
          tl1ReserveAssignment: {
            selected: true,
            assignedCar: 1,
            reserveDriverId: 'pil_0026',
            replacedDriverId: 'pil_0009',
            sessionCode: 'TL1',
          },
          freePracticeData: {
            TL1: {
              sessionCode: 'TL1',
              completed: true,
              stintsHistory: {
                car1: [{ completedLaps: 20, driverId: 'pil_0009', laps: [] }],
                car2: [{ completedLaps: 22, driverId: 'pil_0008', laps: [] }],
              },
            },
          },
        },
      },
    } as unknown as SeasonEventRecord

    const credits = extractRookieParticipationsFromEvent({
      event: eventRecord,
      career,
      careerState: state,
      rookieMaxAge: 25,
    })

    const emmaCredit = credits.find(
      (c) => (c.driverId === 'pil_0026' || c.driverId === 'driver_0026') && c.carIndex === 1,
    )
    const bortoletoCredit = credits.find(
      (c) => c.driverId === 'pil_0009' || c.driverId === 'driver_0009',
    )

    const pass = Boolean(emmaCredit && !bortoletoCredit && credits.length === 1)

    results.push({
      id: 'RQC-03',
      title: 'Barcelona reconhece Emma (pil_0026) retroativamente e exclui Bortoleto',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Emma creditada no Carro 1 (${emmaCredit?.driverName}) e Bortoleto não creditado.`
        : `Falha no cenário Barcelona: credits=${JSON.stringify(credits)}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-04: Card sobe de 0/2 para 1/2 no Carro 1
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_summary_test')
    const state = buildMockState('car_summary_test')

    const eventRecord = {
      id: 'evt_bcn_summary',
      career_id: career.id,
      season_id: 'season_2026',
      round: 5,
      circuit_id: 'circuit_catalunya',
      track_name: 'Barcelona',
      status: 'COMPLETED',
      results: {
        weekendProgress: {
          tl1ReserveAssignment: {
            selected: true,
            assignedCar: 1,
            reserveDriverId: 'driver_0026',
            replacedDriverId: 'driver_0009',
            sessionCode: 'TL1',
          },
          freePracticeData: {
            TL1: {
              sessionCode: 'TL1',
              completed: true,
              stintsHistory: {
                car1: [{ completedLaps: 20, driverId: 'driver_0009', laps: [] }],
              },
            },
          },
        },
      },
    } as unknown as SeasonEventRecord

    const summary = calculateTeamRookieQuotaSummary({
      teamId: career.managed_team_id,
      events: [eventRecord],
      career,
      careerState: state,
      rookieMaxAge: 25,
    })

    const pass =
      summary.car1Credits === 1 && summary.car2Credits === 0 && summary.totalCredits === 1

    results.push({
      id: 'RQC-04',
      title: 'Card sobe de 0/2 para 1/2 no Carro 1 via calculateTeamRookieQuotaSummary',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Cotas apuradas: Carro 1 = ${summary.car1Credits}/2, Carro 2 = ${summary.car2Credits}/2, Total = ${summary.totalCredits}/4.`
        : `Falha: car1Credits=${summary.car1Credits}, car2Credits=${summary.car2Credits}.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-05: Km homologados no ledger servem de fallback se sem stints com voltas (com indicação canônica de carro)
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_fallback_test')
    const state = buildMockState('car_fallback_test')
    state.contracts_ledger!.homologatedMileageLedger = [
      {
        id: 'km_fb_1',
        idempotencyKey: 'DRIVER_LICENCE_KM_car_fallback_test_evt_fb_TL1_C1_driver_0026',
        eventId: 'evt_fb',
        sessionCode: 'TL1',
        driverId: 'driver_0026',
        completedKm: 120.0,
        isHomologated: true,
      } as any,
    ]

    const eventRecord = {
      id: 'evt_fb',
      career_id: career.id,
      season_id: 'season_2026',
      round: 3,
      circuit_id: 'circuit_melbourne',
      track_name: 'Melbourne',
      status: 'COMPLETED',
      results: {
        weekendProgress: {
          freePracticeData: {
            TL1: {
              sessionCode: 'TL1',
              completed: true,
              stintsHistory: {
                // Sem voltas computadas nos stints
                car1: [{ completedLaps: 0, driverId: 'driver_0009', laps: [] }],
              },
            },
          },
        },
      },
    } as unknown as SeasonEventRecord

    const credits = extractRookieParticipationsFromEvent({
      event: eventRecord,
      career,
      careerState: state,
      rookieMaxAge: 25,
    })

    const pass =
      credits.length === 1 && credits[0].driverId === 'driver_0026' && credits[0].carIndex === 1

    results.push({
      id: 'RQC-05',
      title: 'Km homologados no ledger servem de fallback se sessão sem stints com voltas',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Fallback pelo ledger validado com sucesso: piloto ${credits[0]?.driverName} creditado no Carro 1.`
        : `Falha no fallback: credits=${JSON.stringify(credits)}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-06: Assignment + stint + ledger não geram crédito triplo
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_triple_test')
    const state = buildMockState('car_triple_test')
    state.contracts_ledger!.homologatedMileageLedger = [
      {
        id: 'km_t1',
        idempotencyKey: 'DRIVER_LICENCE_KM_car_triple_test_evt_tr_TL1_driver_0026',
        eventId: 'evt_tr',
        sessionCode: 'TL1',
        driverId: 'driver_0026',
        completedKm: 150.0,
        isHomologated: true,
      } as any,
    ]

    const eventRecord = {
      id: 'evt_tr',
      career_id: career.id,
      season_id: 'season_2026',
      round: 4,
      circuit_id: 'circuit_suzuka',
      track_name: 'Suzuka',
      status: 'COMPLETED',
      results: {
        weekendProgress: {
          tl1ReserveAssignment: {
            selected: true,
            assignedCar: 1,
            reserveDriverId: 'driver_0026',
            replacedDriverId: 'driver_0009',
            sessionCode: 'TL1',
          },
          freePracticeData: {
            TL1: {
              sessionCode: 'TL1',
              completed: true,
              stintsHistory: {
                car1: [{ completedLaps: 25, driverId: 'driver_0026', laps: [] }],
              },
            },
          },
        },
      },
    } as unknown as SeasonEventRecord

    const credits = extractRookieParticipationsFromEvent({
      event: eventRecord,
      career,
      careerState: state,
      rookieMaxAge: 25,
    })

    const pass = credits.length === 1 && credits[0].carIndex === 1

    results.push({
      id: 'RQC-06',
      title: 'Assignment + stint + ledger geram estritamente 1 crédito (sem duplicidade)',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Exatamente 1 crédito gerado para o Carro 1 na etapa (total=${credits.length}).`
        : `Falha de deduplicação: ${credits.length} créditos gerados.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-07: Titular que realmente pilotou é avaliado normalmente
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_titular_test')
    const state = buildMockState('car_titular_test')

    const eventRecord = {
      id: 'evt_titular',
      career_id: career.id,
      season_id: 'season_2026',
      round: 6,
      circuit_id: 'circuit_silverstone',
      track_name: 'Silverstone',
      status: 'COMPLETED',
      results: {
        weekendProgress: {
          freePracticeData: {
            TL1: {
              sessionCode: 'TL1',
              completed: true,
              stintsHistory: {
                car1: [{ completedLaps: 20, driverId: 'driver_0009', laps: [] }],
                car2: [{ completedLaps: 22, driverId: 'driver_0008', laps: [] }],
              },
            },
          },
        },
      },
    } as unknown as SeasonEventRecord

    const credits = extractRookieParticipationsFromEvent({
      event: eventRecord,
      career,
      careerState: state,
      rookieMaxAge: 25,
    })

    // Ambos são titulares da equipe -> 0 créditos
    const pass = credits.length === 0

    results.push({
      id: 'RQC-07',
      title: 'Sessão regular sem reservas mantém titulares avaliados (zero créditos espúrios)',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? 'Nenhum crédito concedido aos titulares regulares na ausência de novatos.'
        : `Falha: titulares receberam créditos indevidos: ${JSON.stringify(credits)}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-08: Piloto inelegível (idade ou titular) não recebe só por pilotar
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_inelig')
    const state = buildMockState('car_inelig')

    // Reserva com idade acima do limite (ex: Alonso pilotando como reserva hipotética)
    const eventRecord = {
      id: 'evt_inelig',
      career_id: career.id,
      season_id: 'season_2026',
      round: 7,
      circuit_id: 'circuit_spa',
      track_name: 'Spa',
      status: 'COMPLETED',
      results: {
        weekendProgress: {
          tl1ReserveAssignment: {
            selected: true,
            assignedCar: 1,
            reserveDriverId: 'driver_0005', // Alonso (idade > 25)
            replacedDriverId: 'driver_0009',
            sessionCode: 'TL1',
          },
          freePracticeData: {
            TL1: {
              sessionCode: 'TL1',
              completed: true,
              stintsHistory: {
                car1: [{ completedLaps: 15, driverId: 'driver_0005', laps: [] }],
              },
            },
          },
        },
      },
    } as unknown as SeasonEventRecord

    const credits = extractRookieParticipationsFromEvent({
      event: eventRecord,
      career,
      careerState: state,
      rookieMaxAge: 25,
    })

    const pass = credits.length === 0

    results.push({
      id: 'RQC-08',
      title: 'Piloto inelegível por idade (>25) não recebe crédito mesmo escalado no TL1',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? 'Piloto com mais de 25 anos rejeitado com sucesso pelo validador regulamentar.'
        : `Falha: piloto veterano recebeu crédito indevido: ${JSON.stringify(credits)}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-09: calculateTeamRookieQuotaSummary usa fonte efetiva
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_calsum')
    const state = buildMockState('car_calsum')

    const ev1 = {
      id: 'ev_1',
      career_id: career.id,
      season_id: 'season_2026',
      round: 1,
      results: {
        weekendProgress: {
          tl1ReserveAssignment: {
            selected: true,
            assignedCar: 1,
            reserveDriverId: 'driver_0026',
            replacedDriverId: 'driver_0009',
            sessionCode: 'TL1',
          },
          freePracticeData: {
            TL1: {
              completed: true,
              stintsHistory: { car1: [{ completedLaps: 10, driverId: 'driver_0009' }] },
            },
          },
        },
      },
    } as unknown as SeasonEventRecord

    const summary = calculateTeamRookieQuotaSummary({
      teamId: career.managed_team_id,
      events: [ev1],
      career,
      careerState: state,
      rookieMaxAge: 25,
    })

    const pass =
      summary.participations.length === 1 && summary.participations[0].driverId === 'driver_0026'

    results.push({
      id: 'RQC-09',
      title: 'calculateTeamRookieQuotaSummary consolida créditos do piloto efetivo',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Sumário consolidou participação de ${summary.participations[0]?.driverName} no Carro 1.`
        : `Falha ao consolidar piloto efetivo no sumário.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-10: settleSeasonRookieQuotaFine usa o mesmo resultado
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_settle_match')
    const state = buildMockState('car_settle_match')

    const ev1 = {
      id: 'ev_s1',
      career_id: career.id,
      season_id: 'season_2026',
      round: 1,
      results: {
        weekendProgress: {
          tl1ReserveAssignment: {
            selected: true,
            assignedCar: 1,
            reserveDriverId: 'driver_0026',
            replacedDriverId: 'driver_0009',
            sessionCode: 'TL1',
          },
          freePracticeData: {
            TL1: {
              completed: true,
              stintsHistory: { car1: [{ completedLaps: 10, driverId: 'driver_0009' }] },
            },
          },
        },
      },
    } as unknown as SeasonEventRecord

    const res = await settleSeasonRookieQuotaFine({
      career,
      season: { year: 2026 },
      events: [ev1],
      careerState: state,
      financialService: {
        executeFinancialOperation: async () => ({
          state: state as any,
          receipt: {} as any,
          idempotentReplayed: false,
        }),
      },
    })

    const pass = res.car1Credits === 1 && res.car2Credits === 0 && res.totalPending === 3

    results.push({
      id: 'RQC-10',
      title: 'settleSeasonRookieQuotaFine reflete exatamente o piloto efetivo apurado',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Liquidação apurou car1Credits=${res.car1Credits}, car2Credits=${res.car2Credits}, totalPending=${res.totalPending}.`
        : `Falha na liquidação da temporada.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-11: 1/2 cumprido no Carro 1 -> multa recalculada para US$ 300 mil
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_fine_300k')
    const state = buildMockState('car_fine_300k')

    const ev1 = {
      id: 'ev_f1',
      career_id: career.id,
      season_id: 'season_2026',
      round: 1,
      results: {
        weekendProgress: {
          tl1ReserveAssignment: {
            selected: true,
            assignedCar: 1,
            reserveDriverId: 'driver_0026',
            replacedDriverId: 'driver_0009',
            sessionCode: 'TL1',
          },
          freePracticeData: {
            TL1: {
              completed: true,
              stintsHistory: { car1: [{ completedLaps: 10, driverId: 'driver_0009' }] },
            },
          },
        },
      },
    } as unknown as SeasonEventRecord

    const summary = calculateTeamRookieQuotaSummary({
      teamId: career.managed_team_id,
      events: [ev1],
      career,
      careerState: state,
      rookieMaxAge: 25,
      rookieFpFineUsd: 100000,
    })

    // Carro 1: 1/2 (pendência 1); Carro 2: 0/2 (pendência 2) -> Total pendências: 3 -> Multa: US$ 300.000
    const pass =
      summary.car1Pending === 1 && summary.car2Pending === 2 && summary.projectedFineUsd === 300000

    results.push({
      id: 'RQC-11',
      title: 'Com 1/2 no Carro 1, multa cai de US$ 400 mil para US$ 300 mil (3 pendências x 100k)',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Multa projetada = US$ ${summary.projectedFineUsd.toLocaleString('pt-BR')} (pendências: C1=${summary.car1Pending}, C2=${summary.car2Pending}).`
        : `Falha no valor da multa: ${summary.projectedFineUsd}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-12: 2/2 cumprido nos dois carros -> multa zero (US$ 0)
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_fine_zero')
    const state = buildMockState('car_fine_zero')

    const makeEv = (round: number, car: 1 | 2) =>
      ({
        id: `ev_full_${round}`,
        career_id: career.id,
        season_id: 'season_2026',
        round,
        results: {
          weekendProgress: {
            tl1ReserveAssignment: {
              selected: true,
              assignedCar: car,
              reserveDriverId: 'driver_0026',
              replacedDriverId: car === 1 ? 'driver_0009' : 'driver_0008',
              sessionCode: 'TL1',
            },
            freePracticeData: {
              TL1: {
                completed: true,
                stintsHistory: {
                  [car === 1 ? 'car1' : 'car2']: [{ completedLaps: 15, driverId: 'driver_0026' }],
                },
              },
            },
          },
        },
      }) as unknown as SeasonEventRecord

    const events = [makeEv(1, 1), makeEv(2, 1), makeEv(3, 2), makeEv(4, 2)]

    const summary = calculateTeamRookieQuotaSummary({
      teamId: career.managed_team_id,
      events,
      career,
      careerState: state,
      rookieMaxAge: 25,
      rookieFpFineUsd: 100000,
    })

    const pass =
      summary.car1Credits === 2 &&
      summary.car2Credits === 2 &&
      summary.totalPending === 0 &&
      summary.projectedFineUsd === 0

    results.push({
      id: 'RQC-12',
      title: 'Com 2/2 em ambos os carros, cota 100% cumprida e multa é US$ 0',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Cotas cumpridas integralmente (C1=2/2, C2=2/2). Multa = US$ 0.`
        : `Falha no cumprimento integral: C1=${summary.car1Credits}, C2=${summary.car2Credits}, Fine=${summary.projectedFineUsd}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-13: Save / reload não duplica créditos
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_reload_test')
    const state = buildMockState('car_reload_test')

    const ev = {
      id: 'ev_reload',
      career_id: career.id,
      season_id: 'season_2026',
      round: 1,
      results: {
        weekendProgress: {
          tl1ReserveAssignment: {
            selected: true,
            assignedCar: 1,
            reserveDriverId: 'driver_0026',
            replacedDriverId: 'driver_0009',
            sessionCode: 'TL1',
          },
          freePracticeData: {
            TL1: {
              completed: true,
              stintsHistory: { car1: [{ completedLaps: 10, driverId: 'driver_0009' }] },
            },
          },
        },
      },
    } as unknown as SeasonEventRecord

    // Executa duas vezes simulando recarregamento de tela ou save/reload
    const run1 = extractRookieParticipationsFromEvent({
      event: ev,
      career,
      careerState: state,
      rookieMaxAge: 25,
    })
    const run2 = extractRookieParticipationsFromEvent({
      event: ev,
      career,
      careerState: state,
      rookieMaxAge: 25,
    })

    const pass = run1.length === 1 && run2.length === 1 && run1[0].id === run2[0].id

    results.push({
      id: 'RQC-13',
      title: 'Save/reload e chamadas repetidas são estritamente idempotentes',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Mesmo ID de crédito gerado com consistência: ${run1[0]?.id}.`
        : `Falha na idempotência de extração.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-14: Eventos antigos recalculados sem reprocessar sessão esportiva
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_retro_test')
    const state = buildMockState('car_retro_test')

    // Evento antigo já COMPLETED meses atrás
    const oldEv = {
      id: 'evt_historic_gp',
      career_id: career.id,
      season_id: 'season_2026',
      round: 2,
      status: 'COMPLETED',
      created: '2026-03-15T10:00:00.000Z',
      updated: '2026-03-16T15:00:00.000Z',
      results: {
        weekendProgress: {
          currentStage: 'Completed',
          tl1ReserveAssignment: {
            selected: true,
            assignedCar: 2,
            reserveDriverId: 'driver_0026',
            replacedDriverId: 'driver_0008',
            sessionCode: 'TL1',
          },
          freePracticeData: {
            TL1: {
              sessionCode: 'TL1',
              completed: true,
              stintsHistory: {
                car2: [{ completedLaps: 12, driverId: 'driver_0008', laps: [] }],
              },
            },
          },
        },
      },
    } as unknown as SeasonEventRecord

    const credits = extractRookieParticipationsFromEvent({
      event: oldEv,
      career,
      careerState: state,
      rookieMaxAge: 25,
    })

    const pass =
      credits.length === 1 && credits[0].carIndex === 2 && credits[0].driverId === 'driver_0026'

    results.push({
      id: 'RQC-14',
      title: 'Eventos históricos concluídos são recalculados dinamicamente sem reprocessamento',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Evento histórico recalculado com sucesso (Carro 2 creditado para ${credits[0]?.driverName}).`
        : `Falha ao recalcular evento histórico: credits=${JSON.stringify(credits)}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-15: Ledger de km com stint de titular (caso Barcelona - Emma pil_0026 / C1)
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_ledger_override_test')
    const state = buildMockState('car_ledger_override_test')
    // Adiciona km homologado no ledger para piloto novata Emma (driver_0026 / pil_0026) no Carro 1
    if (!state.contracts_ledger) {
      state.contracts_ledger = {} as any
    }
    state.contracts_ledger.homologatedMileageLedger = [
      {
        id: 'KM_bcn_test',
        idempotencyKey:
          'DRIVER_LICENCE_KM_car_ledger_override_test_evt_barcelona_gp_TL1_C1_pil_0026',
        driverId: 'driver_0026',
        careerId: career.id,
        responsibleTeamId: career.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-05-15',
        activityType: 'TL1' as any,
        completedKm: 195.6,
        isHomologated: true,
        evidenceSource: 'TEST',
        recordedAt: '2026-05-15T10:00:00.000Z',
      },
    ]

    const bcnEv = {
      id: 'evt_barcelona_gp',
      career_id: career.id,
      season_id: 'season_2026',
      round: 6,
      status: 'COMPLETED',
      created: '2026-05-15T10:00:00.000Z',
      updated: '2026-05-16T15:00:00.000Z',
      results: {
        weekendProgress: {
          currentStage: 'Completed',
          // Sem tl1ReserveAssignment gravado
          freePracticeData: {
            TL1: {
              sessionCode: 'TL1',
              completed: true,
              stintsHistory: {
                // Stint gravado em nome do titular com voltas reais
                car1: [{ completedLaps: 25, driverId: 'driver_0009', laps: [] }],
                car2: [{ completedLaps: 27, driverId: 'driver_0038', laps: [] }],
              },
            },
          },
        },
      },
    } as unknown as SeasonEventRecord

    const credits = extractRookieParticipationsFromEvent({
      event: bcnEv,
      career,
      careerState: state,
      rookieMaxAge: 25,
    })

    // Deve creditar Carro 1 para driver_0026 (Emma) e Carro 2 não deve ser creditado
    const pass =
      credits.length === 1 && credits[0].carIndex === 1 && credits[0].driverId === 'driver_0026'

    results.push({
      id: 'RQC-15',
      title: 'Ledger de km homologado prevalece sobre stint residual de titular no mesmo carro',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Crédito atribuído com sucesso a Emma (Carro 1) mesmo com stints registrados pelo titular.`
        : `Falha ao reconhecer novato via ledger com stints de titular: credits=${JSON.stringify(credits)}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-16: ROOKIE-QUOTA-CREDIT-03 - Evento oficializado SEM weekendProgress (recibos apenas)
  // Barcelona round 10 oficializado: results sem weekendProgress, Emma com recibo de km TL1, Bortoleto sem km
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_no_wp_test')
    const state = buildMockState('car_no_wp_test')
    // Emma com recibo DRIVER_LICENCE_KM_RECORDED para Barcelona (evt_barcelona_official)
    // Bortoleto (driver_0009) é driver1, Hulkenberg (driver_0008) é driver2
    // Apenas Emma tem km em TL1 na sessão. Bortoleto não tem km -> Carro 1 atribuído a Emma.
    const barcelonaReceipt = {
      id: 'rec_bcn_emma_km',
      career_id: career.id,
      user_id: career.user_id,
      action_type: 'DRIVER_LICENCE_KM_RECORDED',
      idempotency_key: `DRIVER_LICENCE_KM_${career.id}_evt_barcelona_official_TL1_pil_0026`,
      payload: {
        driverId: 'pil_0026', // Emma
        sessionCode: 'TL1',
        eventId: 'evt_barcelona_official',
        completedKm: 195.6,
      },
      status: 'EXECUTED' as const,
      created: '2026-05-15T10:00:00.000Z',
      updated: '2026-05-15T10:00:00.000Z',
    }

    // Evento de Barcelona sem weekendProgress (como ocorre após a oficialização)
    const bcnOfficialEv = {
      id: 'evt_barcelona_official',
      career_id: career.id,
      season_id: 'season_2026',
      round: 10,
      track_name: 'Barcelona',
      circuit_id: 'circuit_catalunya',
      status: 'COMPLETED',
      results: {
        // weekendProgress ausente (apagado pela oficialização do GP)
        raceWinnerDriverId: 'driver_0001',
      },
    } as unknown as SeasonEventRecord

    // Evento de Mônaco sem recibo de reserva (permanece sem crédito de novato)
    const monacoOfficialEv = {
      id: 'evt_monaco_official',
      career_id: career.id,
      season_id: 'season_2026',
      round: 8,
      track_name: 'Mônaco',
      circuit_id: 'circuit_monaco',
      status: 'COMPLETED',
      results: {
        raceWinnerDriverId: 'driver_0001',
      },
    } as unknown as SeasonEventRecord

    // 1. Extração direta para Barcelona
    const bcnCredits = extractRookieParticipationsFromEvent({
      event: bcnOfficialEv,
      career,
      careerState: state,
      rookieMaxAge: 25,
      receipts: [barcelonaReceipt],
    })

    const emmaCredit = bcnCredits.find(
      (c) => (c.driverId === 'pil_0026' || c.driverId === 'driver_0026') && c.carIndex === 1,
    )
    const bortoletoCredit = bcnCredits.find(
      (c) => c.driverId === 'driver_0009' || c.driverId === 'pil_0009',
    )

    // 2. Extração direta para Mônaco
    const monacoCredits = extractRookieParticipationsFromEvent({
      event: monacoOfficialEv,
      career,
      careerState: state,
      rookieMaxAge: 25,
      receipts: [barcelonaReceipt],
    })

    // 3. Resumo da equipe na temporada: Barcelona + Mônaco
    const summary = calculateTeamRookieQuotaSummary({
      teamId: career.managed_team_id,
      events: [monacoOfficialEv, bcnOfficialEv],
      career,
      careerState: state,
      rookieMaxAge: 25,
      rookieFpFineUsd: 100000,
      receipts: [barcelonaReceipt],
    })

    const pass = Boolean(
      emmaCredit &&
      !bortoletoCredit &&
      bcnCredits.length === 1 &&
      monacoCredits.length === 0 &&
      summary.car1Credits === 1 &&
      summary.car2Credits === 0 &&
      summary.totalCredits === 1 &&
      summary.car1Pending === 1 &&
      summary.car2Pending === 2 &&
      summary.totalPending === 3 &&
      summary.projectedFineUsd === 300000,
    )

    results.push({
      id: 'RQC-16',
      title:
        'Evento sem weekendProgress apura crédito de Emma via recibo, exclui Bortoleto/Mônaco e projeta multa US$ 300 mil',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Barcelona sem weekendProgress: Emma creditada no Carro 1 (1/2), Bortoleto sem crédito, Mônaco sem crédito, total = 1/4 (3 pendências × US$ 100k = US$ 300.000).`
        : `Falha no cenário RQC-16 sem weekendProgress: bcnCredits=${JSON.stringify(bcnCredits)}, monacoCredits=${JSON.stringify(monacoCredits)}, summary=${JSON.stringify(summary)}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-17: ROOKIE-QUOTA-CAR-SIDE-01 - Recibo sem carIndex e sem assignment não cai no Carro 1 por omissão
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_ambiguous_test')
    const state = buildMockState('car_ambiguous_test')

    // Recibo sem carIndex, sem marcador de carro na chave, e nenhum titular rodou
    const ambiguousReceipt = {
      id: 'rec_ambiguous_km',
      career_id: career.id,
      user_id: career.user_id,
      action_type: 'DRIVER_LICENCE_KM_RECORDED',
      idempotency_key: `DRIVER_LICENCE_KM_${career.id}_evt_ambiguous_TL1_driver_0026`,
      payload: {
        driverId: 'driver_0026',
        sessionCode: 'TL1',
        eventId: 'evt_ambiguous',
        completedKm: 212.1,
      },
      status: 'EXECUTED' as const,
      created: '2026-07-01T10:00:00.000Z',
      updated: '2026-07-01T10:00:00.000Z',
    }

    const ambiguousEv = {
      id: 'evt_ambiguous',
      career_id: career.id,
      season_id: 'season_2026',
      round: 15,
      track_name: 'Circuito Teste',
      circuit_id: 'circuit_generic',
      status: 'COMPLETED',
      results: {}, // sem weekendProgress, sem tl1ReserveAssignment
    } as unknown as SeasonEventRecord

    const credits = extractRookieParticipationsFromEvent({
      event: ambiguousEv,
      career,
      careerState: state,
      rookieMaxAge: 25,
      receipts: [ambiguousReceipt],
    })

    // Sem evidência de carro nem de stint (nenhum titular rodou), NÃO pode cair no Carro 1 por omissão:
    // Deve ficar sem crédito (0 créditos)
    const pass = credits.length === 0

    results.push({
      id: 'RQC-17',
      title: 'Recibo sem carIndex, sem assignment e sem stint não pode cair no Carro 1 por omissão',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? 'Correto: recibo totalmente ambíguo não foi atribuído cegamente ao Carro 1 (zero créditos concedidos).'
        : `Falha: recibo ambíguo foi atribuído indevidamente a um carro: credits=${JSON.stringify(credits)}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-18: ROOKIE-QUOTA-CAR-SIDE-01 - Recibo com carIndex: 2 no payload atribui ao Carro 2
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_silverstone_c2_test')
    const state = buildMockState('car_silverstone_c2_test')

    // Recibo idêntico ao de Silverstone com carIndex: 2
    const silverstoneReceipt = {
      id: 'rec_silverstone_emma_km',
      career_id: career.id,
      user_id: career.user_id,
      action_type: 'DRIVER_LICENCE_KM_RECORDED',
      idempotency_key: `DRIVER_LICENCE_KM_${career.id}_evt_silverstone_TL1_driver_0026`,
      payload: {
        carIndex: 2,
        driverId: 'driver_0026',
        sessionCode: 'TL1',
        eventId: 'evt_silverstone',
        completedKm: 212.1,
      },
      status: 'EXECUTED' as const,
      created: '2026-07-05T14:00:00.000Z',
      updated: '2026-07-05T14:00:00.000Z',
    }

    const silverstoneEv = {
      id: 'evt_silverstone',
      career_id: career.id,
      season_id: 'season_2026',
      round: 12,
      track_name: 'Silverstone Circuit',
      circuit_id: 'circuit_silverstone',
      status: 'COMPLETED',
      results: {}, // sem weekendProgress
    } as unknown as SeasonEventRecord

    const credits = extractRookieParticipationsFromEvent({
      event: silverstoneEv,
      career,
      careerState: state,
      rookieMaxAge: 25,
      receipts: [silverstoneReceipt],
    })

    const c2Credit = credits.find((c) => c.carIndex === 2)
    const c1Credit = credits.find((c) => c.carIndex === 1)
    const pass = Boolean(c2Credit && !c1Credit && credits.length === 1)

    results.push({
      id: 'RQC-18',
      title: 'Recibo com payload.carIndex = 2 atribui confiavelmente ao Carro 2',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Silverstone com carIndex: 2 atribuído perfeitamente ao Carro 2 (${c2Credit?.driverName}).`
        : `Falha: credits=${JSON.stringify(credits)}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-19: ROOKIE-QUOTA-CREDIT-04 - Recibo de Barcelona com carIndex: 1 + Silverstone com carIndex: 2 consolida 2/4 e US$ 200k
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_rqc04_consolidation')
    const state = buildMockState('car_rqc04_consolidation')

    const bcnReceipt = {
      id: '6hryqqx8dw3egii',
      career_id: career.id,
      user_id: career.user_id,
      action_type: 'DRIVER_LICENCE_KM_RECORDED',
      idempotency_key: `DRIVER_LICENCE_KM_${career.id}_3jgwhlrvg905hbs_TL1_pil_0026`,
      payload: {
        carIndex: 1,
        completedKm: 195.6,
        driverId: 'pil_0026',
        eventId: '3jgwhlrvg905hbs',
        sessionCode: 'TL1',
      },
      status: 'EXECUTED' as const,
      created: '2026-10-28T17:57:59.893Z',
      updated: '2026-10-28T17:57:59.893Z',
    }

    const silverstoneReceipt = {
      id: '7zbxnn204ls90xb',
      career_id: career.id,
      user_id: career.user_id,
      action_type: 'DRIVER_LICENCE_KM_RECORDED',
      idempotency_key: `DRIVER_LICENCE_KM_${career.id}_ee2zg92qod5p1xb_TL1_pil_0026`,
      payload: {
        carIndex: 2,
        completedKm: 212.1,
        driverId: 'pil_0026',
        eventId: 'ee2zg92qod5p1xb',
        sessionCode: 'TL1',
      },
      status: 'EXECUTED' as const,
      created: '2026-10-29T14:05:47.901Z',
      updated: '2026-10-29T14:29:45.213Z',
    }

    // Monaco (R8) - Sem recibo de novato
    const monacoEv = {
      id: 'kyxelfle50ycv7k',
      career_id: career.id,
      season_id: 'season_2026',
      round: 8,
      track_name: 'Circuit de Monaco',
      status: 'COMPLETED',
      results: {},
    } as unknown as SeasonEventRecord

    // Barcelona (R9) - Recibo com carIndex: 1
    const bcnEv = {
      id: '3jgwhlrvg905hbs',
      career_id: career.id,
      season_id: 'season_2026',
      round: 9,
      track_name: 'Circuit de Barcelona-Catalunya',
      status: 'COMPLETED',
      results: {},
    } as unknown as SeasonEventRecord

    // Madring (R10) - Sem recibo de novato
    const madringEv = {
      id: 'zjwkac82tuhzeaq',
      career_id: career.id,
      season_id: 'season_2026',
      round: 10,
      track_name: 'Madring',
      status: 'COMPLETED',
      results: {},
    } as unknown as SeasonEventRecord

    // Red Bull Ring (R11) - Sem recibo de novato
    const rbrEv = {
      id: '34wdafjb1lg4aad',
      career_id: career.id,
      season_id: 'season_2026',
      round: 11,
      track_name: 'Red Bull Ring',
      status: 'COMPLETED',
      results: {},
    } as unknown as SeasonEventRecord

    // Silverstone (R12) - Recibo com carIndex: 2
    const silverstoneEv = {
      id: 'ee2zg92qod5p1xb',
      career_id: career.id,
      season_id: 'season_2026',
      round: 12,
      track_name: 'Silverstone Circuit',
      status: 'COMPLETED',
      results: {},
    } as unknown as SeasonEventRecord

    const allEvents = [monacoEv, bcnEv, madringEv, rbrEv, silverstoneEv]
    const allReceipts = [bcnReceipt, silverstoneReceipt]

    const summary = calculateTeamRookieQuotaSummary({
      teamId: career.managed_team_id,
      events: allEvents,
      career,
      careerState: state,
      rookieMaxAge: 25,
      rookieFpFineUsd: 100000,
      receipts: allReceipts,
    })

    const pass = Boolean(
      summary.car1Credits === 1 &&
      summary.car2Credits === 1 &&
      summary.totalCredits === 2 &&
      summary.car1Pending === 1 &&
      summary.car2Pending === 1 &&
      summary.totalPending === 2 &&
      summary.projectedFineUsd === 200000 &&
      summary.participations.length === 2 &&
      summary.participations.some((p) => p.round === 9 && p.carIndex === 1) &&
      summary.participations.some((p) => p.round === 12 && p.carIndex === 2),
    )

    results.push({
      id: 'RQC-19',
      title:
        'ROOKIE-QUOTA-CREDIT-04: Barcelona C1 (1/2) + Silverstone C2 (1/2) consolida Total 2/4 e multa US$ 200.000',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Consolidação real aprovada: Carro 1 = 1/2 (Emma R9), Carro 2 = 1/2 (Emma R12), Total = 2/4, Multa = US$ 200.000, R8/R10/R11 sem créditos.`
        : `Falha na consolidação: car1=${summary.car1Credits}, car2=${summary.car2Credits}, total=${summary.totalCredits}, pending=${summary.totalPending}, fine=${summary.projectedFineUsd}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // RQC-20: RQC-MONACO-REPAIR - Recibo de Mônaco com carIndex: 1 + Barcelona C1 + Silverstone C2 consolida Carro 1: 2/2, Carro 2: 1/2, Total 3/4 e multa US$ 100.000
  {
    const t0 = performance.now()
    const career = buildMockCareer('car_rqc_monaco_consolidation')
    const state = buildMockState('car_rqc_monaco_consolidation')

    const monacoReceipt = {
      id: 'rcpt_monaco_tl1_emma',
      career_id: career.id,
      user_id: career.user_id,
      action_type: 'DRIVER_LICENCE_KM_RECORDED',
      idempotency_key: `DRIVER_LICENCE_KM_${career.id}_kyxelfle50ycv7k_TL1_pil_0026`,
      payload: {
        carIndex: 1,
        completedKm: 120.1,
        driverId: 'pil_0026',
        eventId: 'kyxelfle50ycv7k',
        sessionCode: 'TL1',
      },
      status: 'EXECUTED' as const,
      created: '2026-10-28T14:48:25.963Z',
      updated: '2026-10-28T14:48:25.963Z',
    }

    const bcnReceipt = {
      id: '6hryqqx8dw3egii',
      career_id: career.id,
      user_id: career.user_id,
      action_type: 'DRIVER_LICENCE_KM_RECORDED',
      idempotency_key: `DRIVER_LICENCE_KM_${career.id}_3jgwhlrvg905hbs_TL1_pil_0026`,
      payload: {
        carIndex: 1,
        completedKm: 195.6,
        driverId: 'pil_0026',
        eventId: '3jgwhlrvg905hbs',
        sessionCode: 'TL1',
      },
      status: 'EXECUTED' as const,
      created: '2026-10-28T17:57:59.893Z',
      updated: '2026-10-28T17:57:59.893Z',
    }

    const silverstoneReceipt = {
      id: '7zbxnn204ls90xb',
      career_id: career.id,
      user_id: career.user_id,
      action_type: 'DRIVER_LICENCE_KM_RECORDED',
      idempotency_key: `DRIVER_LICENCE_KM_${career.id}_ee2zg92qod5p1xb_TL1_pil_0026`,
      payload: {
        carIndex: 2,
        completedKm: 212.1,
        driverId: 'pil_0026',
        eventId: 'ee2zg92qod5p1xb',
        sessionCode: 'TL1',
      },
      status: 'EXECUTED' as const,
      created: '2026-10-29T14:05:47.901Z',
      updated: '2026-10-29T14:29:45.213Z',
    }

    // Monaco (R8) - Recibo com carIndex: 1
    const monacoEv = {
      id: 'kyxelfle50ycv7k',
      career_id: career.id,
      season_id: 'season_2026',
      round: 8,
      track_name: 'Circuit de Monaco',
      status: 'COMPLETED',
      results: {},
    } as unknown as SeasonEventRecord

    // Barcelona (R9) - Recibo com carIndex: 1
    const bcnEv = {
      id: '3jgwhlrvg905hbs',
      career_id: career.id,
      season_id: 'season_2026',
      round: 9,
      track_name: 'Circuit de Barcelona-Catalunya',
      status: 'COMPLETED',
      results: {},
    } as unknown as SeasonEventRecord

    // Madring (R10) - Sem recibo de novato
    const madringEv = {
      id: 'zjwkac82tuhzeaq',
      career_id: career.id,
      season_id: 'season_2026',
      round: 10,
      track_name: 'Madring',
      status: 'COMPLETED',
      results: {},
    } as unknown as SeasonEventRecord

    // Red Bull Ring (R11) - Sem recibo de novato
    const rbrEv = {
      id: '34wdafjb1lg4aad',
      career_id: career.id,
      season_id: 'season_2026',
      round: 11,
      track_name: 'Red Bull Ring',
      status: 'COMPLETED',
      results: {},
    } as unknown as SeasonEventRecord

    // Silverstone (R12) - Recibo com carIndex: 2
    const silverstoneEv = {
      id: 'ee2zg92qod5p1xb',
      career_id: career.id,
      season_id: 'season_2026',
      round: 12,
      track_name: 'Silverstone Circuit',
      status: 'COMPLETED',
      results: {},
    } as unknown as SeasonEventRecord

    const allEvents = [monacoEv, bcnEv, madringEv, rbrEv, silverstoneEv]
    const allReceipts = [monacoReceipt, bcnReceipt, silverstoneReceipt]

    const summary = calculateTeamRookieQuotaSummary({
      teamId: career.managed_team_id,
      events: allEvents,
      career,
      careerState: state,
      rookieMaxAge: 25,
      rookieFpFineUsd: 100000,
      receipts: allReceipts,
    })

    const pass = Boolean(
      summary.car1Credits === 2 &&
      summary.car2Credits === 1 &&
      summary.totalCredits === 3 &&
      summary.car1Pending === 0 &&
      summary.car2Pending === 1 &&
      summary.totalPending === 1 &&
      summary.projectedFineUsd === 100000 &&
      summary.participations.length === 3 &&
      summary.participations.some((p) => p.round === 8 && p.carIndex === 1) &&
      summary.participations.some((p) => p.round === 9 && p.carIndex === 1) &&
      summary.participations.some((p) => p.round === 12 && p.carIndex === 2),
    )

    results.push({
      id: 'RQC-20',
      title:
        'RQC-MONACO-REPAIR: Mônaco C1 (120,1 km) + Barcelona C1 + Silverstone C2 consolida Carro 1: 2/2, Carro 2: 1/2, Total 3/4 e multa US$ 100.000',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Consolidação com reparo de Mônaco aprovada: Carro 1 = 2/2 (Emma R8 + R9), Carro 2 = 1/2 (Emma R12), Total = 3/4, Pendência = 1 (Carro 2), Multa = US$ 100.000.`
        : `Falha na consolidação: car1=${summary.car1Credits}, car2=${summary.car2Credits}, total=${summary.totalCredits}, pending=${summary.totalPending}, fine=${summary.projectedFineUsd}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  const passed = results.filter((r) => r.status === 'PASS').length
  const failed = results.filter((r) => r.status === 'FAIL').length
  const blocked = results.filter((r) => r.status === 'BLOCKED_ENVIRONMENT').length

  return {
    suiteId: 'ROOKIE-QUOTA-CREDIT-04',
    suiteName: 'Suíte de Crédito de Cotas de Novatos para Piloto Efetivo',
    version: 'v0.0.363',
    executedAt: new Date().toISOString(),
    summary: {
      total: results.length,
      passed,
      failed,
      blocked,
      status: failed > 0 ? 'HAS_FAILURES' : blocked > 0 ? 'BLOCKED' : 'ALL_PASS',
    },
    results,
  }
}
