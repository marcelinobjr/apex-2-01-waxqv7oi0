// src/data/isolatedTl1RegTests.ts
// APEX GP Manager 2.0 — Suíte Canônica TL1-REG-01
// Cenários T1 a T12: Registro Canônico no Ledger de Superlicença no TL1

import pb from '@/lib/pocketbase/client'
import { circuits } from '@/data/game'
import { weekendStateService } from '@/services/weekendStateService'
import {
  recordHomologatedMileageEvent,
  evaluateDriverSuperlicenceEligibility,
  getDriverMileageEvents,
  getTotalHomologatedMileageKm,
  getDriverLicensingRecord,
  SUPERLICENCE_REGULATORY_CONFIG,
  type HomologatedMileageEvent,
} from '@/services/superlicenceService'
import { calculateTeamRookieQuotaSummary } from '@/services/rookieQuotaService'
import { registerProceduralDriver } from '@/services/rookieRegistry'
import type { GeneratedDriverCandidate } from '@/types/rookieGeneration'
import type { CareerRecord, CareerStateRecord, CareerReceiptRecord } from '@/services/career'
import type { SeasonEventRecord, CarComponentRecord } from '@/services/teamManagement'
import type { WeekendProgressState } from '@/services/weekendModel'

export interface Tl1RegScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface Tl1RegTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: Tl1RegScenarioResult[]
}

function buildMockCareer(
  careerId: string,
  teamId: string,
  d1Id: string,
  d2Id: string,
): {
  career: CareerRecord
  careerState: CareerStateRecord
} {
  const career: CareerRecord = {
    id: careerId,
    user_id: 'usr_tl1_reg_qa',
    name: 'Carreira Teste TL1-REG-01',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'F1_CANONICAL',
    manager_archetype_id: 'ARC_01',
    managed_team_id: teamId,
    managed_team_power_factor: 100,
    master_seed: 'SEED_TL1_REG',
    rules_frozen: {
      financialCapAmount: 135_000_000,
      rookieMaxAge: 22,
      rookieFpFineUsd: 100_000,
    } as any,
    teams_config_frozen: [
      {
        teamId,
        teamName: 'Equipe Teste TL1 Reg',
        teamCode: 'TLR',
        powerFactor: 100,
        driver1Id: d1Id,
        driver2Id: d2Id,
        engineId: 'eng_0001',
      },
    ],
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const careerState: CareerStateRecord = {
    id: `cs_${careerId}`,
    career_id: careerId,
    user_id: 'usr_tl1_reg_qa',
    cash_balance: 30_000_000,
    cost_cap_budget: 135_000_000,
    cost_cap_spent: 5_000_000,
    team_morale: 80,
    sponsor_income_annual: 60_000_000,
    facilities_state: { driver_academy: 3 },
    contracts_ledger: {
      driver1: { driverId: d1Id, salaryAnnual: 10_000_000, durationYears: 2 },
      driver2: { driverId: d2Id, salaryAnnual: 8_000_000, durationYears: 2 },
      engineSupplier: { engineId: 'eng_0001', costAnnual: 15_000_000, durationYears: 2 },
      debts: [],
      academyDrivers: [],
      academyTrainings: [],
      homologatedMileageLedger: [],
      driverLicensingLedger: {},
    },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  return { career, careerState }
}

function buildMockEvent(
  eventId: string,
  careerId: string,
  circuitId: string = 'bahrain',
): SeasonEventRecord {
  return {
    id: eventId,
    career_id: careerId,
    user_id: 'usr_tl1_reg_qa',
    season_id: 'season_2026',
    circuit_id: circuitId,
    round: 1,
    track_name: 'Circuito Internacional de Sakhir',
    country_code: 'BHR',
    status: 'SCHEDULED',
    weekend_format: 'CONVENTIONAL',
    weather: {
      condition: 'SECO',
      airTempC: 28,
      trackTempC: 35,
    },
    results: {} as any,
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }
}

function createYouthDriver(id: string, name: string, birthDate: string): GeneratedDriverCandidate {
  const candidate: GeneratedDriverCandidate = {
    id,
    isProceduralRookie: true,
    generationAlgorithmVersion: 'ROOKIE_GEN_v1.0',
    careerSeed: 'SEED_TL1_REG',
    generationSeasonYear: 2026,
    classIndex: 1,
    archetypeTier: 'HIGH_POTENTIAL',
    portraitCode: 'DRV_0190',
    portraitAssetId: 'AST-DRV-0190',
    dataNascimento: birthDate,
    ageAtGeneration: 16,
    initialMarketStatus: 'FREE_AGENT',
    genero: 'Masculino',
    displayIndex: 999,
    nome: name,
    primeiroNome: name.split(' ')[0] || 'Piloto',
    sobrenome: name.split(' ')[1] || 'Teste',
    sigla: name.slice(0, 3).toUpperCase(),
    pais: 'Brasil',
    codigoPais: 'BR',
    equipe: 'Sem equipe',
    numeroPreferido: 88,
    overall: 68,
    ritmo: 68,
    consistencia: 68,
    ultrapassagem: 68,
    imagem: '',
    atributos: {
      qualifyingPace: 68,
      racePace: 68,
      consistency: 68,
      starts: 68,
      overtaking: 68,
      defending: 68,
      wetWeather: 68,
      tyreManagement: 68,
      adaptability: 68,
      technicalFeedback: 68,
      pressureControl: 68,
      teamwork: 68,
      potentialMax: 90,
      developmentRate: 80,
      personality: 'equilibrado',
    },
  }
  registerProceduralDriver(candidate)
  return candidate
}

export async function executeTl1RegTestSuite(): Promise<Tl1RegTestSuiteReport> {
  const scenarios: Tl1RegScenarioResult[] = []
  let checksPassed = 0
  let totalChecks = 0

  function registerScenario(
    scenarioId: string,
    scenarioName: string,
    passed: boolean,
    details: string,
    metrics?: Record<string, unknown>,
  ) {
    totalChecks++
    if (passed) checksPassed++
    scenarios.push({
      scenarioId,
      scenarioName,
      passed,
      details,
      metrics,
    })
  }

  // Backup dos mocks globais do PocketBase
  const origCarCompGetFullList = pb.collection('car_components').getFullList
  const origCarCompUpdate = pb.collection('car_components').update
  const origCarCompGetOne = pb.collection('car_components').getOne
  const origReceiptsCreate = pb.collection('career_receipts').create
  const origReceiptsGetFullList = pb.collection('career_receipts').getFullList
  const origEventsGetOne = pb.collection('season_events').getOne
  const origEventsUpdate = pb.collection('season_events').update
  const origCareerStateGetFirst = pb.collection('career_state').getFirstListItem
  const origCareerStateUpdate = pb.collection('career_state').update
  const origAuthStoreRecord = (pb.authStore as any).record

  try {
    // Configura auth store
    ;(pb.authStore as any).record = { id: 'usr_tl1_reg_qa' }

    // =========================================================================
    // T1: Titular no TL1: 40 km no ledger dele, sem duplicação
    // =========================================================================
    {
      const careerId = 'car_t1'
      const driverA = 'driver_0001'
      const driverB = 'driver_0002'
      const { career, careerState } = buildMockCareer(careerId, 'team_t1', driverA, driverB)
      const event = buildMockEvent('evt_t1', careerId)

      const state = weekendStateService.getWeekendState(event, career)
      weekendStateService.ensurePracticeSession(event, career, 'TL1', state)
      const session = state.freePracticeData.TL1!
      // Stint de 8 voltas no Carro 1 com circuito de ~5.0km = 40 km
      session.stintsHistory = {
        car1: [
          {
            stintNumber: 1,
            driverId: driverA,
            completedLaps: 8,
            targetLaps: 8,
            isReserveDriver: false,
          } as any,
        ],
        car2: [],
      }

      // Mock PocketBase para Car Components & Career State
      pb.collection('car_components').getFullList = async () => []
      pb.collection('season_events').update = async (_id: string, data: any) => {
        if (data.results) event.results = data.results
        return event as any
      }
      pb.collection('career_state').getFirstListItem = async () => careerState as any
      pb.collection('career_state').update = async (_id: string, changes: any) => {
        Object.assign(careerState, changes)
        return careerState as any
      }

      await weekendStateService.completePracticeSession(event, career, 'TL1', state)

      const eventsD1 = getDriverMileageEvents(driverA, careerState)
      const totalKmD1 = getTotalHomologatedMileageKm(driverA, careerState)

      const passed =
        eventsD1.length === 1 &&
        eventsD1[0].completedKm === 40 &&
        eventsD1[0].activityType === 'OFFICIAL_FP1' &&
        eventsD1[0].idempotencyKey ===
          `SUPERLICENCE_KM_${careerId}_${event.id}_TL1_C1_${driverA}` &&
        totalKmD1 === 40

      registerScenario(
        'T1',
        'Titular no TL1: 40 km no ledger dele, sem duplicação',
        passed,
        passed
          ? `Titular ${driverA} recebeu exatamente 40 km no ledger via OFFICIAL_FP1 com chave canônica SUPERLICENCE_KM_${careerId}_${event.id}_TL1_C1_${driverA}.`
          : `Falha: eventos=${eventsD1.length}, totalKm=${totalKmD1}`,
        { eventsCount: eventsD1.length, totalKm: totalKmD1 },
      )
    }

    // =========================================================================
    // T2: Reserva no Carro 1: DRIVER_R recebe 40 km; DRIVER_A recebe 0 km daquela sessão
    // =========================================================================
    {
      const careerId = 'car_t2'
      const driverA = 'driver_0001'
      const driverB = 'driver_0002'
      const driverR = 'gen_driver_r_t2'
      createYouthDriver(driverR, 'Piloto Reserva T2', '2008-01-01')

      const { career, careerState } = buildMockCareer(careerId, 'team_t2', driverA, driverB)
      const event = buildMockEvent('evt_t2', careerId)

      let state = weekendStateService.getWeekendState(event, career)
      // Conceder autorização para TL1 poder ser escalado no TL1
      careerState.contracts_ledger!.driverLicensingLedger = {
        [driverR]: {
          driverId: driverR,
          careerId,
          status: 'PROVISIONAL_FP_AUTHORIZED',
          origin: 'PROVISIONAL_REGULATORY',
        },
      }
      state = weekendStateService.setTl1ReserveDriverAssignment(
        state,
        career,
        { selected: true, assignedCar: 1, reserveDriverId: driverR, replacedDriverId: driverA },
        careerState,
      )

      weekendStateService.ensurePracticeSession(event, career, 'TL1', state)
      const session = state.freePracticeData.TL1!
      session.stintsHistory = {
        car1: [
          {
            stintNumber: 1,
            driverId: driverR,
            completedLaps: 8,
            targetLaps: 8,
            isReserveDriver: true,
          } as any,
        ],
        car2: [],
      }

      pb.collection('car_components').getFullList = async () => []
      pb.collection('career_state').getFirstListItem = async () => careerState as any
      pb.collection('career_state').update = async (_id: string, changes: any) => {
        Object.assign(careerState, changes)
        return careerState as any
      }

      await weekendStateService.completePracticeSession(event, career, 'TL1', state)

      const eventsR = getDriverMileageEvents(driverR, careerState)
      const totalKmR = getTotalHomologatedMileageKm(driverR, careerState)
      const eventsA = getDriverMileageEvents(driverA, careerState)
      const totalKmA = getTotalHomologatedMileageKm(driverA, careerState)

      const passed =
        eventsR.length === 1 &&
        eventsR[0].completedKm === 40 &&
        eventsR[0].activityType === 'OFFICIAL_FP1' &&
        eventsR[0].idempotencyKey === `SUPERLICENCE_KM_${careerId}_${event.id}_TL1_C1_${driverR}` &&
        totalKmR === 40 &&
        eventsA.length === 0 &&
        totalKmA === 0

      registerScenario(
        'T2',
        'Reserva no Carro 1: DRIVER_R recebe 40 km; DRIVER_A recebe 0 km daquela sessão',
        passed,
        passed
          ? `Reserva ${driverR} recebeu 40 km e titular substituído ${driverA} recebeu 0 km na sessão.`
          : `Falha: eventosR=${eventsR.length}, kmR=${totalKmR}, eventosA=${eventsA.length}, kmA=${totalKmA}`,
        { kmR: totalKmR, kmA: totalKmA },
      )
    }

    // =========================================================================
    // T3: Reserva no Carro 2: mesmo comportamento no segundo cockpit
    // =========================================================================
    {
      const careerId = 'car_t3'
      const driverA = 'driver_0001'
      const driverB = 'driver_0002'
      const driverR = 'gen_driver_r_t3'
      createYouthDriver(driverR, 'Piloto Reserva T3', '2008-01-01')

      const { career, careerState } = buildMockCareer(careerId, 'team_t3', driverA, driverB)
      const event = buildMockEvent('evt_t3', careerId)

      let state = weekendStateService.getWeekendState(event, career)
      careerState.contracts_ledger!.driverLicensingLedger = {
        [driverR]: {
          driverId: driverR,
          careerId,
          status: 'PROVISIONAL_FP_AUTHORIZED',
          origin: 'PROVISIONAL_REGULATORY',
        },
      }
      state = weekendStateService.setTl1ReserveDriverAssignment(
        state,
        career,
        { selected: true, assignedCar: 2, reserveDriverId: driverR, replacedDriverId: driverB },
        careerState,
      )

      weekendStateService.ensurePracticeSession(event, career, 'TL1', state)
      const session = state.freePracticeData.TL1!
      session.stintsHistory = {
        car1: [],
        car2: [
          {
            stintNumber: 1,
            driverId: driverR,
            completedLaps: 8,
            targetLaps: 8,
            isReserveDriver: true,
          } as any,
        ],
      }

      pb.collection('car_components').getFullList = async () => []
      pb.collection('career_state').getFirstListItem = async () => careerState as any
      pb.collection('career_state').update = async (_id: string, changes: any) => {
        Object.assign(careerState, changes)
        return careerState as any
      }

      await weekendStateService.completePracticeSession(event, career, 'TL1', state)

      const eventsR = getDriverMileageEvents(driverR, careerState)
      const totalKmR = getTotalHomologatedMileageKm(driverR, careerState)
      const eventsB = getDriverMileageEvents(driverB, careerState)
      const totalKmB = getTotalHomologatedMileageKm(driverB, careerState)

      const passed =
        eventsR.length === 1 &&
        eventsR[0].completedKm === 40 &&
        eventsR[0].activityType === 'OFFICIAL_FP1' &&
        eventsR[0].idempotencyKey === `SUPERLICENCE_KM_${careerId}_${event.id}_TL1_C2_${driverR}` &&
        totalKmR === 40 &&
        eventsB.length === 0 &&
        totalKmB === 0

      registerScenario(
        'T3',
        'Reserva no Carro 2: mesmo comportamento no segundo cockpit',
        passed,
        passed
          ? `Reserva ${driverR} no C2 recebeu 40 km e titular substituído ${driverB} recebeu 0 km na sessão.`
          : `Falha: eventosR=${eventsR.length}, kmR=${totalKmR}, eventosB=${eventsB.length}, kmB=${totalKmB}`,
        { kmR: totalKmR, kmB: totalKmB },
      )
    }

    // =========================================================================
    // T4: Reservas simultâneos: cada substituto recebe apenas seus próprios km
    // =========================================================================
    {
      const careerId = 'car_t4'
      const driverA = 'driver_0001'
      const driverB = 'driver_0002'
      const driverR1 = 'gen_driver_r1_t4'
      const driverR2 = 'gen_driver_r2_t4'
      createYouthDriver(driverR1, 'Reserva 1 T4', '2008-01-01')
      createYouthDriver(driverR2, 'Reserva 2 T4', '2008-01-01')

      const { career, careerState } = buildMockCareer(careerId, 'team_t4', driverA, driverB)
      const event = buildMockEvent('evt_t4', careerId)

      const state = weekendStateService.getWeekendState(event, career)
      weekendStateService.ensurePracticeSession(event, career, 'TL1', state)
      const session = state.freePracticeData.TL1!

      // Simulando resolução de efetivo com reserva em C1 e reserva em C2
      // (por ex. via stintsHistory com driverId efetivo e mock/state override)
      state.tl1ReserveAssignment = {
        selected: true,
        assignedCar: 1,
        reserveDriverId: driverR1,
        replacedDriverId: driverA,
        sessionCode: 'TL1',
        selectedAt: new Date().toISOString(),
      }
      // Para o Carro 2, mock de stint direto com driverR2
      session.stintsHistory = {
        car1: [
          {
            stintNumber: 1,
            driverId: driverR1,
            completedLaps: 8, // 40 km
            targetLaps: 8,
          } as any,
        ],
        car2: [
          {
            stintNumber: 1,
            driverId: driverR2,
            completedLaps: 6, // 30 km
            targetLaps: 6,
          } as any,
        ],
      }

      // Para testar efetivo de Carro 2 quando houver substituto
      const origResolve = weekendStateService.resolveEffectiveCockpitDriver
      weekendStateService.resolveEffectiveCockpitDriver = (st, sess, car, def) => {
        if (sess === 'TL1' && car === 1) {
          return {
            effectiveDriverId: driverR1,
            isReserve: true,
            primaryDriverId: driverA,
            assignedCar: 1,
          }
        }
        if (sess === 'TL1' && car === 2) {
          return {
            effectiveDriverId: driverR2,
            isReserve: true,
            primaryDriverId: driverB,
            assignedCar: 2,
          }
        }
        return origResolve.call(weekendStateService, st, sess, car, def)
      }

      pb.collection('car_components').getFullList = async () => []
      pb.collection('career_state').getFirstListItem = async () => careerState as any
      pb.collection('career_state').update = async (_id: string, changes: any) => {
        Object.assign(careerState, changes)
        return careerState as any
      }

      try {
        await weekendStateService.completePracticeSession(event, career, 'TL1', state)
      } finally {
        weekendStateService.resolveEffectiveCockpitDriver = origResolve
      }

      const kmR1 = getTotalHomologatedMileageKm(driverR1, careerState)
      const kmR2 = getTotalHomologatedMileageKm(driverR2, careerState)
      const kmA = getTotalHomologatedMileageKm(driverA, careerState)
      const kmB = getTotalHomologatedMileageKm(driverB, careerState)

      const passed = kmR1 === 40 && kmR2 === 30 && kmA === 0 && kmB === 0

      registerScenario(
        'T4',
        'Reservas simultâneos: cada substituto recebe apenas seus próprios km',
        passed,
        passed
          ? `R1 recebeu 40 km e R2 recebeu 30 km. Titulares A e B mantiveram 0 km.`
          : `Falha: kmR1=${kmR1}, kmR2=${kmR2}, kmA=${kmA}, kmB=${kmB}`,
        { kmR1, kmR2, kmA, kmB },
      )
    }

    // =========================================================================
    // T5: Km diferentes: Carro 1 = 40 km, Carro 2 = 27 km — cada piloto efetivo recebe seu valor real
    // =========================================================================
    {
      const careerId = 'car_t5'
      const driverA = 'driver_0001'
      const driverB = 'driver_0002'
      const { career, careerState } = buildMockCareer(careerId, 'team_t5', driverA, driverB)
      // Circuito com 5.412 km por volta (ex: Sakhir lapKm = 5.412 ou circuito personalizado com 2.7 km / 5.4 km)
      // Vamos criar circuito mock ou usar voltas calculadas
      // Sakhir tem extensão 5.412 km: 8 voltas = 43.3 km
      // Para ter exatamente Carro 1 = 40 km e Carro 2 = 27 km, usaremos um circuito com extensão exata de 5.0 km
      // Ou deixaremos a extensão padrão: circuits[0] (Sakhir) = 5.412 km
      // Se lapKm = 5.0: Carro 1 com 8 voltas = 40 km; Carro 2 com 5.4 voltas ou circuito austria (4.318km)
      // Vamos verificar: circuitObj.extensaoKm de red_bull_ring = 4.318, monaco = 3.337
      // Para garantir valores exatos de teste, podemos selecionar circuito com extensão conhecida ou calcular voltas:
      // Se circuit_id for 'interlagos' (4.309 km) ou se setarmos circuito com extensaoKm conhecida
      // Ou no event.circuit_id usar um circuito com lapKm que multiplicará as voltas
      const testCircuit = circuits.find((c) => c.extensaoKm === 5.0) || circuits[0]
      const lapKm = testCircuit.extensaoKm || 5.0
      // car1Laps = 40 / lapKm, car2Laps = 27 / lapKm
      const car1Laps = 8
      const car2Laps = 5

      const event = buildMockEvent('evt_t5', careerId, testCircuit.id)

      const state = weekendStateService.getWeekendState(event, career)
      weekendStateService.ensurePracticeSession(event, career, 'TL1', state)
      const session = state.freePracticeData.TL1!
      session.stintsHistory = {
        car1: [
          {
            stintNumber: 1,
            driverId: driverA,
            completedLaps: car1Laps,
            targetLaps: car1Laps,
          } as any,
        ],
        car2: [
          {
            stintNumber: 1,
            driverId: driverB,
            completedLaps: car2Laps,
            targetLaps: car2Laps,
          } as any,
        ],
      }

      const expectedCar1Km = Math.round(car1Laps * lapKm * 10) / 10
      const expectedCar2Km = Math.round(car2Laps * lapKm * 10) / 10

      pb.collection('car_components').getFullList = async () => []
      pb.collection('career_state').getFirstListItem = async () => careerState as any
      pb.collection('career_state').update = async (_id: string, changes: any) => {
        Object.assign(careerState, changes)
        return careerState as any
      }

      await weekendStateService.completePracticeSession(event, career, 'TL1', state)

      const kmD1 = getTotalHomologatedMileageKm(driverA, careerState)
      const kmD2 = getTotalHomologatedMileageKm(driverB, careerState)

      const passed = kmD1 === expectedCar1Km && kmD2 === expectedCar2Km && kmD1 !== kmD2

      registerScenario(
        'T5',
        'Km diferentes: cada piloto efetivo recebe seu valor real com base nas voltas completadas',
        passed,
        passed
          ? `Carro 1 registrou ${kmD1} km para ${driverA} e Carro 2 registrou ${kmD2} km para ${driverB}.`
          : `Falha: kmD1=${kmD1} (esperado ${expectedCar1Km}), kmD2=${kmD2} (esperado ${expectedCar2Km})`,
        { kmD1, kmD2, expectedCar1Km, expectedCar2Km },
      )
    }

    // =========================================================================
    // T6: Zero km: piloto efetivo sem distância não recebe km fictício
    // =========================================================================
    {
      const careerId = 'car_t6'
      const driverA = 'driver_0001'
      const driverB = 'driver_0002'
      const { career, careerState } = buildMockCareer(careerId, 'team_t6', driverA, driverB)
      const event = buildMockEvent('evt_t6', careerId)

      const state = weekendStateService.getWeekendState(event, career)
      weekendStateService.ensurePracticeSession(event, career, 'TL1', state)
      const session = state.freePracticeData.TL1!
      // Carro 1 sem voltas completadas (0 voltas)
      session.stintsHistory = {
        car1: [
          {
            stintNumber: 1,
            driverId: driverA,
            completedLaps: 0,
            targetLaps: 5,
          } as any,
        ],
        car2: [],
      }

      pb.collection('car_components').getFullList = async () => []
      pb.collection('career_state').getFirstListItem = async () => careerState as any
      pb.collection('career_state').update = async (_id: string, changes: any) => {
        Object.assign(careerState, changes)
        return careerState as any
      }

      await weekendStateService.completePracticeSession(event, career, 'TL1', state)

      const eventsD1 = getDriverMileageEvents(driverA, careerState)
      const kmD1 = getTotalHomologatedMileageKm(driverA, careerState)

      const passed = eventsD1.length === 0 && kmD1 === 0

      registerScenario(
        'T6',
        'Zero km: piloto efetivo sem distância não recebe km fictício',
        passed,
        passed
          ? `Nenhum evento gravado e 0 km creditados ao piloto com zero voltas físicas completadas.`
          : `Falha: eventosD1=${eventsD1.length}, kmD1=${kmD1}`,
        { eventsCount: eventsD1.length, kmD1 },
      )
    }

    // =========================================================================
    // T7: Idempotência: reprocessar a mesma sessão 10 vezes — total de km igual, um único lançamento efetivo
    // =========================================================================
    {
      const careerId = 'car_t7'
      const driverA = 'driver_0001'
      const driverB = 'driver_0002'
      const { career, careerState } = buildMockCareer(careerId, 'team_t7', driverA, driverB)
      const event = buildMockEvent('evt_t7', careerId)

      const state = weekendStateService.getWeekendState(event, career)
      weekendStateService.ensurePracticeSession(event, career, 'TL1', state)
      const session = state.freePracticeData.TL1!
      session.stintsHistory = {
        car1: [
          {
            stintNumber: 1,
            driverId: driverA,
            completedLaps: 8,
            targetLaps: 8,
          } as any,
        ],
        car2: [],
      }

      pb.collection('car_components').getFullList = async () => []
      pb.collection('career_state').getFirstListItem = async () => careerState as any
      pb.collection('career_state').update = async (_id: string, changes: any) => {
        Object.assign(careerState, changes)
        return careerState as any
      }

      // Reprocessa 10 vezes consecutivas
      for (let i = 0; i < 10; i++) {
        await weekendStateService.completePracticeSession(event, career, 'TL1', state)
      }

      const eventsD1 = getDriverMileageEvents(driverA, careerState)
      const kmD1 = getTotalHomologatedMileageKm(driverA, careerState)

      const passed = eventsD1.length === 1 && kmD1 === 40

      registerScenario(
        'T7',
        'Idempotência: reprocessar a mesma sessão 10 vezes — total de km igual, um único lançamento efetivo',
        passed,
        passed
          ? `Após 10 reprocessamentos, apenas 1 evento permaneceu no ledger com exatos 40 km.`
          : `Falha: eventosD1=${eventsD1.length}, kmD1=${kmD1}`,
        { runsCount: 10, eventsCount: eventsD1.length, totalKm: kmD1 },
      )
    }

    // =========================================================================
    // T8: Sessão seguinte: mesmo piloto em outro TL1 oficial — km acumulam legitimamente
    // =========================================================================
    {
      const careerId = 'car_t8'
      const driverA = 'driver_0001'
      const driverB = 'driver_0002'
      const { career, careerState } = buildMockCareer(careerId, 'team_t8', driverA, driverB)
      const eventRound1 = buildMockEvent('evt_t8_r1', careerId)
      eventRound1.round = 1
      const eventRound2 = buildMockEvent('evt_t8_r2', careerId)
      eventRound2.round = 2

      pb.collection('car_components').getFullList = async () => []
      pb.collection('career_state').getFirstListItem = async () => careerState as any
      pb.collection('career_state').update = async (_id: string, changes: any) => {
        Object.assign(careerState, changes)
        return careerState as any
      }

      // Rodada 1 - TL1: 40 km
      const state1 = weekendStateService.getWeekendState(eventRound1, career)
      weekendStateService.ensurePracticeSession(eventRound1, career, 'TL1', state1)
      state1.freePracticeData.TL1!.stintsHistory = {
        car1: [{ stintNumber: 1, driverId: driverA, completedLaps: 8, targetLaps: 8 } as any],
        car2: [],
      }
      await weekendStateService.completePracticeSession(eventRound1, career, 'TL1', state1)

      // Rodada 2 - TL1: 50 km (10 voltas)
      const state2 = weekendStateService.getWeekendState(eventRound2, career)
      weekendStateService.ensurePracticeSession(eventRound2, career, 'TL1', state2)
      state2.freePracticeData.TL1!.stintsHistory = {
        car1: [{ stintNumber: 1, driverId: driverA, completedLaps: 10, targetLaps: 10 } as any],
        car2: [],
      }
      await weekendStateService.completePracticeSession(eventRound2, career, 'TL1', state2)

      const eventsD1 = getDriverMileageEvents(driverA, careerState)
      const kmD1 = getTotalHomologatedMileageKm(driverA, careerState)

      const passed = eventsD1.length === 2 && kmD1 === 90

      registerScenario(
        'T8',
        'Sessão seguinte: mesmo piloto em outro TL1 oficial — km acumulam legitimamente',
        passed,
        passed
          ? `Dois TL1 oficiais distintos acumularam legitimamente 40 km + 50 km = 90 km em 2 eventos.`
          : `Falha: eventosD1=${eventsD1.length}, kmD1=${kmD1}`,
        { eventsCount: eventsD1.length, totalKm: kmD1 },
      )
    }

    // =========================================================================
    // T9: Titular retorna: reserva fez TL1, titular volta na sessão seguinte — km do TL1 permanecem no reserva
    // =========================================================================
    {
      const careerId = 'car_t9'
      const driverA = 'driver_0001'
      const driverB = 'driver_0002'
      const driverR = 'gen_driver_r_t9'
      createYouthDriver(driverR, 'Reserva T9', '2008-01-01')

      const { career, careerState } = buildMockCareer(careerId, 'team_t9', driverA, driverB)
      const event = buildMockEvent('evt_t9', careerId)

      let state = weekendStateService.getWeekendState(event, career)
      careerState.contracts_ledger!.driverLicensingLedger = {
        [driverR]: {
          driverId: driverR,
          careerId,
          status: 'PROVISIONAL_FP_AUTHORIZED',
          origin: 'PROVISIONAL_REGULATORY',
        },
      }
      // Reserva escalado no TL1
      state = weekendStateService.setTl1ReserveDriverAssignment(
        state,
        career,
        { selected: true, assignedCar: 1, reserveDriverId: driverR, replacedDriverId: driverA },
        careerState,
      )
      weekendStateService.ensurePracticeSession(event, career, 'TL1', state)
      state.freePracticeData.TL1!.stintsHistory = {
        car1: [
          {
            stintNumber: 1,
            driverId: driverR,
            completedLaps: 8,
            targetLaps: 8,
            isReserveDriver: true,
          } as any,
        ],
        car2: [],
      }

      pb.collection('car_components').getFullList = async () => []
      pb.collection('career_state').getFirstListItem = async () => careerState as any
      pb.collection('career_state').update = async (_id: string, changes: any) => {
        Object.assign(careerState, changes)
        return careerState as any
      }

      // Conclui TL1
      state = await weekendStateService.completePracticeSession(event, career, 'TL1', state)

      // Transição para TL2: titular DRIVER_A retorna ao cockpit
      const effDriverTL2 = weekendStateService.resolveEffectiveCockpitDriver(
        state,
        'TL2',
        1,
        driverA,
      )

      // Conclui TL2 com titular fazendo 10 voltas (50 km)
      weekendStateService.ensurePracticeSession(event, career, 'TL2', state)
      state.freePracticeData.TL2!.stintsHistory = {
        car1: [{ stintNumber: 1, driverId: driverA, completedLaps: 10, targetLaps: 10 } as any],
        car2: [],
      }
      state = await weekendStateService.completePracticeSession(event, career, 'TL2', state)

      const kmR = getTotalHomologatedMileageKm(driverR, careerState)
      const kmA = getTotalHomologatedMileageKm(driverA, careerState)

      // O TL1 credita no reserva (40 km). O TL2 não é TL1, então não credita no ledger de TL1
      const passed =
        effDriverTL2.effectiveDriverId === driverA &&
        effDriverTL2.isReserve === false &&
        kmR === 40 &&
        kmA === 0

      registerScenario(
        'T9',
        'Titular retorna: reserva fez TL1, titular volta na sessão seguinte — km do TL1 permanecem no reserva',
        passed,
        passed
          ? `Titular ${driverA} reassumiu no TL2 sem resíduos; os 40 km do TL1 permaneceram no reserva ${driverR}.`
          : `Falha: effDriverTL2=${effDriverTL2.effectiveDriverId}, kmR=${kmR}, kmA=${kmA}`,
        { effDriverTL2: effDriverTL2.effectiveDriverId, kmR, kmA },
      )
    }

    // =========================================================================
    // T10: Rookie quota: participação do reserva continua detectada corretamente via stintsHistory; serviço intacto
    // =========================================================================
    {
      const careerId = 'car_t10'
      const driverA = 'driver_0001'
      const driverB = 'driver_0002'
      const driverR = 'gen_driver_r_t10'
      // Jovem de 19 anos (elegível para Rookie Quota <= 22 anos)
      createYouthDriver(driverR, 'Rookie T10', '2007-03-10')

      const { career, careerState } = buildMockCareer(careerId, 'team_t10', driverA, driverB)
      const event = buildMockEvent('evt_t10', careerId)

      let state = weekendStateService.getWeekendState(event, career)
      careerState.contracts_ledger!.driverLicensingLedger = {
        [driverR]: {
          driverId: driverR,
          careerId,
          status: 'PROVISIONAL_FP_AUTHORIZED',
          origin: 'PROVISIONAL_REGULATORY',
        },
      }
      state = weekendStateService.setTl1ReserveDriverAssignment(
        state,
        career,
        { selected: true, assignedCar: 1, reserveDriverId: driverR, replacedDriverId: driverA },
        careerState,
      )
      weekendStateService.ensurePracticeSession(event, career, 'TL1', state)
      state.freePracticeData.TL1!.stintsHistory = {
        car1: [
          {
            stintNumber: 1,
            driverId: driverR,
            completedLaps: 8,
            targetLaps: 8,
            isReserveDriver: true,
          } as any,
        ],
        car2: [],
      }

      pb.collection('car_components').getFullList = async () => []
      pb.collection('career_state').getFirstListItem = async () => careerState as any
      pb.collection('career_state').update = async (_id: string, changes: any) => {
        Object.assign(careerState, changes)
        return careerState as any
      }

      await weekendStateService.completePracticeSession(event, career, 'TL1', state)

      // Calcula o resumo da cota de novatos usando rookieQuotaService intacto
      const quotaSummary = calculateTeamRookieQuotaSummary({
        teamId: 'team_t10',
        teamName: 'Equipe T10',
        events: [event],
        career,
        careerState,
        rookieMaxAge: 22,
      })

      const passed =
        quotaSummary.car1Credits === 1 &&
        quotaSummary.participations.some((p) => p.driverId === driverR && p.carIndex === 1)

      registerScenario(
        'T10',
        'Rookie quota: participação do reserva continua detectada corretamente via stintsHistory; serviço intacto',
        passed,
        passed
          ? `Participação do novato ${driverR} computada na cota do Carro 1 via rookieQuotaService intacto (créditos Carro 1 = 1).`
          : `Falha: car1Credits=${quotaSummary.car1Credits}, participations=${quotaSummary.participations.length}`,
        { car1Credits: quotaSummary.car1Credits },
      )
    }

    // =========================================================================
    // T11: Regras FIA preservadas: piloto abaixo da idade mínima pode ter o evento registrado conforme contrato do serviço, mas não recebe autorização indevida
    // =========================================================================
    {
      const careerId = 'car_t11'
      const driverUnderage = 'gen_driver_16yo_t11'
      // 16 anos em 2026-06-01
      createYouthDriver(driverUnderage, 'Piloto 16 Anos T11', '2010-01-15')

      const { career, careerState } = buildMockCareer(
        careerId,
        'team_t11',
        'driver_0001',
        'driver_0002',
      )

      // Registrar 40 km via recordHomologatedMileageEvent
      const recResult = recordHomologatedMileageEvent({
        careerId,
        careerState,
        driverId: driverUnderage,
        responsibleTeamId: 'team_t11',
        seasonYear: 2026,
        eventDate: '2026-06-01',
        activityType: 'OFFICIAL_FP1',
        completedKm: 40,
        evidenceSource: 'TL1 Oficial',
        idempotencyKey: `SUPERLICENCE_KM_${careerId}_evt_t11_TL1_C1_${driverUnderage}`,
      })

      const evalEligibility = evaluateDriverSuperlicenceEligibility({
        driverId: driverUnderage,
        career,
        careerState: recResult.updatedState,
        referenceDate: '2026-06-01',
      })

      const licRecord = getDriverLicensingRecord(driverUnderage, recResult.updatedState)

      const passed =
        recResult.event.completedKm === 40 &&
        evalEligibility.age === 16 &&
        evalEligibility.meetsAgeForFp === false &&
        evalEligibility.canObtainFpAuthorization === false &&
        evalEligibility.meetsAgeForSuperlicence === false &&
        evalEligibility.canRequestSuperlicenceIssuance === false &&
        licRecord.status === 'NONE'

      registerScenario(
        'T11',
        'Regras FIA preservadas: registrar km ≠ conceder licença (piloto de 16 anos não recebe autorização)',
        passed,
        passed
          ? `Km registrado no ledger (${recResult.event.completedKm} km), mas idade ${evalEligibility.age} anos bloqueou rigorosamente emissão de licença (status ${licRecord.status}).`
          : `Falha: age=${evalEligibility.age}, canFp=${evalEligibility.canObtainFpAuthorization}, licStatus=${licRecord.status}`,
        { age: evalEligibility.age, status: licRecord.status, km: recResult.event.completedKm },
      )
    }

    // =========================================================================
    // T12: Reprodução do SC-L com validação de km homologados para Superlicença
    // =========================================================================
    {
      const sclCareerId = 'car_t12_scl'
      const sclManagedTeamId = 'team_t12'
      const driverA = 'driver_0001'
      const driverB = 'driver_0002'
      const driverR = 'gen_driver_r_t12'
      createYouthDriver(driverR, 'Reserva SCL T12', '2008-01-01')

      const { career, careerState } = buildMockCareer(
        sclCareerId,
        sclManagedTeamId,
        driverA,
        driverB,
      )
      ;(career as any).careerState = careerState
      ;(career as any).state = careerState

      const compStore = new Map<string, CarComponentRecord>()
      const receiptStore = new Map<string, CareerReceiptRecord>()

      const compEngineC1: CarComponentRecord = {
        id: 'comp_eng_c1_t12',
        career_id: sclCareerId,
        user_id: 'usr_tl1_reg_qa',
        team_id: sclManagedTeamId,
        car_index: 1,
        component_type: 'engine',
        component_name: 'PU Carro 1',
        level: 1,
        condition_pct: 100,
        mileage_km: 0,
        engine_unit_number: 1,
        physical_serial: 'PU-C1-001',
        season_year: 2026,
        driver_id: driverA,
        status: 'ACTIVE_INSTALLED',
        is_installed: true,
        penalty_incurred: false,
        usage_history: [],
        installation_history: [],
        created: new Date().toISOString(),
        updated: new Date().toISOString(),
      }

      const compFloorC1: CarComponentRecord = {
        id: 'comp_floor_c1_t12',
        career_id: sclCareerId,
        user_id: 'usr_tl1_reg_qa',
        team_id: sclManagedTeamId,
        car_index: 1,
        component_type: 'floor',
        component_name: 'Assoalho Carro 1',
        level: 1,
        condition_pct: 100,
        mileage_km: 0,
        physical_serial: 'FL-C1-001',
        season_year: 2026,
        driver_id: driverA,
        status: 'ACTIVE_INSTALLED',
        is_installed: true,
        penalty_incurred: false,
        usage_history: [],
        created: new Date().toISOString(),
        updated: new Date().toISOString(),
      }

      const compEngineC2: CarComponentRecord = {
        id: 'comp_eng_c2_t12',
        career_id: sclCareerId,
        user_id: 'usr_tl1_reg_qa',
        team_id: sclManagedTeamId,
        car_index: 2,
        component_type: 'engine',
        component_name: 'PU Carro 2',
        level: 1,
        condition_pct: 100,
        mileage_km: 0,
        engine_unit_number: 1,
        physical_serial: 'PU-C2-001',
        season_year: 2026,
        driver_id: driverB,
        status: 'ACTIVE_INSTALLED',
        is_installed: true,
        penalty_incurred: false,
        usage_history: [],
        installation_history: [],
        created: new Date().toISOString(),
        updated: new Date().toISOString(),
      }

      const compFloorC2: CarComponentRecord = {
        id: 'comp_floor_c2_t12',
        career_id: sclCareerId,
        user_id: 'usr_tl1_reg_qa',
        team_id: sclManagedTeamId,
        car_index: 2,
        component_type: 'floor',
        component_name: 'Assoalho Carro 2',
        level: 1,
        condition_pct: 100,
        mileage_km: 0,
        physical_serial: 'FL-C2-001',
        season_year: 2026,
        driver_id: driverB,
        status: 'ACTIVE_INSTALLED',
        is_installed: true,
        penalty_incurred: false,
        usage_history: [],
        created: new Date().toISOString(),
        updated: new Date().toISOString(),
      }

      compStore.set(compEngineC1.id, compEngineC1)
      compStore.set(compFloorC1.id, compFloorC1)
      compStore.set(compEngineC2.id, compEngineC2)
      compStore.set(compFloorC2.id, compFloorC2)

      pb.collection('car_components').getOne = async <T = CarComponentRecord>(id: string) => {
        const item = compStore.get(id)
        if (!item) throw new Error(`Componente ${id} não encontrado`)
        return JSON.parse(JSON.stringify(item)) as T
      }

      pb.collection('car_components').getFullList = async <T = CarComponentRecord>(
        options?: any,
      ) => {
        let list = Array.from(compStore.values())
        if (options?.filter) {
          const filterStr: string = options.filter
          if (filterStr.includes('is_installed = true')) {
            list = list.filter((c) => c.is_installed === true)
          }
        }
        return JSON.parse(JSON.stringify(list)) as T[]
      }

      pb.collection('car_components').update = async <T = CarComponentRecord>(
        id: string,
        data: any,
      ) => {
        const existing = compStore.get(id)
        if (!existing) throw new Error(`Componente ${id} não encontrado`)
        const updated = { ...existing, ...data, updated: new Date().toISOString() }
        compStore.set(id, updated)
        return JSON.parse(JSON.stringify(updated)) as T
      }

      pb.collection('career_receipts').create = async <T = CareerReceiptRecord>(data: any) => {
        const record = { ...data, id: `rcpt_${Date.now()}`, created: new Date().toISOString() }
        receiptStore.set(data.idempotency_key, record)
        return JSON.parse(JSON.stringify(record)) as T
      }

      pb.collection('career_receipts').getFullList = async <T = CareerReceiptRecord>(
        options?: any,
      ) => {
        let list = Array.from(receiptStore.values())
        if (options?.filter) {
          const match = options.filter.match(/idempotency_key = "([^"]+)"/)
          if (match) list = list.filter((r) => r.idempotency_key === match[1])
        }
        return JSON.parse(JSON.stringify(list)) as T[]
      }

      pb.collection('career_state').getFirstListItem = async () => careerState as any
      pb.collection('career_state').update = async (_id: string, changes: any) => {
        Object.assign(careerState, changes)
        return careerState as any
      }

      const sclEvent = buildMockEvent('evt_t12', sclCareerId)
      pb.collection('season_events').getOne = async <T = SeasonEventRecord>() => sclEvent as any
      pb.collection('season_events').update = async <T = SeasonEventRecord>(
        _id: string,
        data: any,
      ) => {
        if (data.results) sclEvent.results = data.results
        return sclEvent as any
      }

      let sclState = weekendStateService.getWeekendState(sclEvent, career)
      careerState.contracts_ledger!.driverLicensingLedger = {
        [driverR]: {
          driverId: driverR,
          careerId: sclCareerId,
          status: 'PROVISIONAL_FP_AUTHORIZED',
          origin: 'PROVISIONAL_REGULATORY',
        },
      }

      sclState = weekendStateService.setTl1ReserveDriverAssignment(
        sclState,
        career,
        { selected: true, assignedCar: 1, reserveDriverId: driverR, replacedDriverId: driverA },
        careerState,
      )

      sclState = weekendStateService.ensurePracticeSession(sclEvent, career, 'TL1', sclState).state
      sclState.freePracticeData.TL1!.stintsHistory = {
        car1: [
          {
            stintNumber: 1,
            driverId: driverR,
            completedLaps: 8,
            targetLaps: 8,
            isReserveDriver: true,
          } as any,
        ],
        car2: [
          {
            stintNumber: 1,
            driverId: driverB,
            completedLaps: 10,
            targetLaps: 10,
            isReserveDriver: false,
          } as any,
        ],
      }
      sclState.freePracticeData.TL1!.sessionMileageKm = { car1: 40, car2: 50 }

      // Conclui TL1
      sclState = await weekendStateService.completePracticeSession(
        sclEvent,
        career,
        'TL1',
        sclState,
      )

      const expectedEngineIdempC1 = `ENGINE_USAGE_${sclCareerId}_${sclEvent.id}_TL1_${driverR}`
      const receiptEngineC1 = receiptStore.get(expectedEngineIdempC1)
      const expectedAeroIdempC1 = `AERO_USAGE_${sclCareerId}_${sclEvent.id}_TL1_${driverR}_${compFloorC1.id}`
      const receiptAeroC1 = receiptStore.get(expectedAeroIdempC1)

      const eventsR = getDriverMileageEvents(driverR, careerState)
      const kmR = getTotalHomologatedMileageKm(driverR, careerState)
      const kmA = getTotalHomologatedMileageKm(driverA, careerState)
      const kmB = getTotalHomologatedMileageKm(driverB, careerState)

      // Verificar elegibilidade de Superlicença do DRIVER_R:
      // Tem 40 km homologados, mas para Superlicença completa são necessários 1.200 km
      const evalR = evaluateDriverSuperlicenceEligibility({
        driverId: driverR,
        career,
        careerState,
        referenceDate: '2026-06-01',
      })

      const checkEngineOk = receiptEngineC1 !== undefined
      const checkAeroOk = receiptAeroC1 !== undefined
      const checkKmROk = kmR === 40
      const checkKmAOk = kmA === 0
      const checkKmBOk = kmB === 50
      const checkSlNotAutoGranted =
        evalR.meetsKmForSuperlicence === false && evalR.canRequestSuperlicenceIssuance === false

      const passed =
        checkEngineOk &&
        checkAeroOk &&
        checkKmROk &&
        checkKmAOk &&
        checkKmBOk &&
        checkSlNotAutoGranted

      registerScenario(
        'T12',
        'Reprodução do SC-L: ENGINE, AERO e km homologados atribuídos a DRIVER_R sem concessão automática de Superlicença',
        passed,
        passed
          ? `DRIVER_R recebeu ENGINE, AERO e 40 km homologados. DRIVER_A permaneceu com 0 km e Carro 2 com DRIVER_B (50 km). 40 km não concedem Superlicença completa (falta ${SUPERLICENCE_REGULATORY_CONFIG.minKmFullSuperlicence - kmR} km).`
          : `Falha: engine=${checkEngineOk}, aero=${checkAeroOk}, kmR=${kmR}, kmA=${kmA}, kmB=${kmB}, slNotGranted=${checkSlNotAutoGranted}`,
        { kmR, kmA, kmB, canRequestSuperlicence: evalR.canRequestSuperlicenceIssuance },
      )
    }
  } finally {
    // Restaura mocks
    pb.collection('car_components').getFullList = origCarCompGetFullList
    pb.collection('car_components').update = origCarCompUpdate
    pb.collection('car_components').getOne = origCarCompGetOne
    pb.collection('career_receipts').create = origReceiptsCreate
    pb.collection('career_receipts').getFullList = origReceiptsGetFullList
    pb.collection('season_events').getOne = origEventsGetOne
    pb.collection('season_events').update = origEventsUpdate
    pb.collection('career_state').getFirstListItem = origCareerStateGetFirst
    pb.collection('career_state').update = origCareerStateUpdate
    ;(pb.authStore as any).record = origAuthStoreRecord
  }

  const passed = checksPassed === totalChecks

  return {
    suiteName: 'TL1-REG-01 — REGISTRO CANÔNICO DE QUILOMETRAGEM NO TL1',
    version: '0.0.240',
    timestamp: new Date().toISOString(),
    passed,
    checksPassed,
    totalChecks,
    scenarios,
  }
}
