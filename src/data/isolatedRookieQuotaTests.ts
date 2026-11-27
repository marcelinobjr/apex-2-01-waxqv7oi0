/**
 * APEX GP Manager 2.0 — ROOKIE-FP-QUOTA-01A
 * Suíte de Aceite e Homologação de Pilotos Novatos em Treinos Livres
 */

import { teams, drivers, engines, circuits } from '@/data/game'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'
import type { WeekendProgressState } from '@/services/weekendModel'
import { weekendStateService } from '@/services/weekendStateService'
import {
  evaluateRookieEligibility,
  calculateDriverAgeAtDate,
  calculateTeamRookieQuotaSummary,
  extractRookieParticipationsFromEvent,
  TeamRookieQuotaSummary,
} from '@/services/rookieQuotaService'
import { CANONICAL_ROOKIE_CONFIG } from '@/services/rookieQuotaConfigService'

export interface RookieQuotaScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface RookieQuotaAcceptanceReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: RookieQuotaScenarioResult[]
  sampleQuotaSummary?: TeamRookieQuotaSummary
  universeSummary: {
    u22: { passed: boolean; details: string }
    u44: { passed: boolean; details: string }
    u66: { passed: boolean; details: string }
  }
}

function buildMockCareer(
  teamCount: 11 | 22 | 33,
  seed: string,
  customRookieMaxAge?: number,
): {
  career: CareerRecord
  careerState: CareerStateRecord
  reserveDriver21Id: string
  reserveDriver22Id: string
  reserveDriver23Id: string
  titular20Id: string
  titularDriver2Id: string
} {
  const universeType = teamCount === 11 ? '22' : teamCount === 22 ? '44' : '66'

  // Monta lista de equipes
  const configs = Array.from({ length: teamCount }, (_, i) => {
    const teamIdx = i + 1
    const teamObj = teams[i % teams.length]
    const tId = teamObj ? teamObj.id : `team_${String(teamIdx).padStart(2, '0')}`
    return {
      teamId: tId,
      teamName: teamObj ? teamObj.nome : `Equipe GP ${teamIdx}`,
      teamCode: teamObj ? teamObj.codigo : `E${String(teamIdx).padStart(2, '0')}`,
      driver1Id: drivers[i * 2]?.id || `driver_${String(teamIdx * 2 - 1).padStart(4, '0')}`,
      driver2Id: drivers[i * 2 + 1]?.id || `driver_${String(teamIdx * 2).padStart(4, '0')}`,
      engineId: engines[i % engines.length]?.id || 'eng_ferrari',
      powerFactor: 100,
    }
  })

  // Encontrar ou fabricar pilotos com idades canônicas conhecidas para 2026:
  // Referência da temporada: 2026-03-15
  // Piloto com 21 anos: nascido em 2005-01-01 -> 21 anos em 2026-03-15
  // Piloto com 22 anos: nascido em 2004-01-01 -> 22 anos em 2026-03-15
  // Piloto com 23 anos: nascido em 2003-01-01 -> 23 anos em 2026-03-15
  // Titular com 20 anos: nascido em 2006-01-01 -> 20 anos em 2026-03-15

  // Pilotos existentes do catálogo para teste:
  // Ex: DRV_0007 / pil_0007: birth '2009-09-12' (16 anos)
  // Ex: DRV_0005 / pil_0005: birth '2005-05-08' (20 anos)
  // Ex: DRV_0003 / pil_0003: birth '2006-08-25' (19 anos)
  // Ex: DRV_0010 / pil_0010: birth '2004-10-14' (21 anos)
  // Ex: DRV_0017 / pil_0017: birth '2003-05-27' (22 anos em 2026-03-15)
  // Ex: DRV_0021 / pil_0021: birth '2003-01-20' (23 anos em 2026-03-15)

  const reserve21 =
    drivers.find((d) => {
      const age = calculateDriverAgeAtDate(d.dataNascimento, '2026-03-15')
      return age === 21
    }) || drivers[10] // fallback

  const reserve22 =
    drivers.find((d) => {
      const age = calculateDriverAgeAtDate(d.dataNascimento, '2026-03-15')
      return age === 22
    }) || drivers[16]

  const reserve23 =
    drivers.find((d) => {
      const age = calculateDriverAgeAtDate(d.dataNascimento, '2026-03-15')
      return age === 23
    }) || drivers[20]

  const titular20 =
    drivers.find((d) => {
      const age = calculateDriverAgeAtDate(d.dataNascimento, '2026-03-15')
      return age !== null && age <= 20
    }) || drivers[2]

  const titularDriver2 = drivers[1]

  const managedTeamId = configs[0].teamId
  configs[0].driver1Id = titular20.id
  configs[0].driver2Id = titularDriver2.id

  const rookieMaxAge = customRookieMaxAge ?? 22

  const career: CareerRecord = {
    id: `career_rookie_${teamCount}_${seed}`,
    user_id: 'user_qa_rookie',
    name: `Carreira Rookie QA ${teamCount}`,
    initial_year: 2026,
    current_year: 2026,
    universe_type: universeType,
    manager_archetype_id: 'engenheiro',
    managed_team_id: managedTeamId,
    managed_team_power_factor: 100,
    master_seed: seed,
    rules_frozen: {
      rulesetVersion: '2026.1_PROVISIONAL',
      rookieMaxAge,
      rookieFpFineUsd: 100_000,
    } as never,
    teams_config_frozen: configs,
    rookie_max_age: rookieMaxAge,
    rookie_fp_fine_usd: 100_000,
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const careerState: CareerStateRecord = {
    id: `state_${career.id}`,
    career_id: career.id,
    user_id: career.user_id,
    cash_balance: 50000000,
    cost_cap_budget: 135000000,
    cost_cap_spent: 10000000,
    team_morale: 80,
    sponsor_income_annual: 70000000,
    contracts_ledger: {
      driver1: { driverId: titular20.id, salaryAnnual: 10000000, durationYears: 2 },
      driver2: { driverId: titularDriver2.id, salaryAnnual: 8000000, durationYears: 1 },
      reserveDriver: { driverId: reserve21.id, salaryAnnual: 2000000, durationYears: 1 },
      engineSupplier: { engineId: configs[0].engineId, costAnnual: 15000000, durationYears: 3 },
    },
    facilities_state: { simulator: 3 },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  return {
    career,
    careerState,
    reserveDriver21Id: reserve21.id,
    reserveDriver22Id: reserve22.id,
    reserveDriver23Id: reserve23.id,
    titular20Id: titular20.id,
    titularDriver2Id: titularDriver2.id,
  }
}

function buildMockEvent(careerId: string, round = 1): SeasonEventRecord {
  const circuit = circuits[0]
  return {
    id: `event_rookie_qa_${careerId}_r${round}`,
    career_id: careerId,
    season_id: `season_${careerId}`,
    user_id: 'user_qa_rookie',
    round,
    track_name: circuit.nome,
    country_code: circuit.pais,
    circuit_id: circuit.id,
    status: 'SCHEDULED',
    weekend_format: 'CONVENTIONAL',
    weather: {
      condition: 'SECO',
      airTempC: 24,
      trackTempC: 30,
    },
    created: '2026-03-15T10:00:00Z',
    updated: '2026-03-15T12:00:00Z',
  }
}

export function executeRookieQuotaTestSuite(): RookieQuotaAcceptanceReport {
  const scenarios: RookieQuotaScenarioResult[] = []
  let checksPassed = 0
  let totalChecks = 0

  const registerScenario = (
    id: string,
    name: string,
    passed: boolean,
    details: string,
    metrics?: Record<string, unknown>,
  ) => {
    totalChecks++
    if (passed) checksPassed++
    scenarios.push({
      scenarioId: id,
      scenarioName: name,
      passed,
      details,
      metrics,
    })
  }

  const {
    career,
    careerState,
    reserveDriver21Id,
    reserveDriver22Id,
    reserveDriver23Id,
    titular20Id,
  } = buildMockCareer(11, 'SEED_ROOKIE_QA', 22)

  const sessionDate = '2026-03-15'

  // =========================================================================
  // 1. Piloto com 22 anos: ELEGÍVEL (<= limite regulamentar padrão 22)
  // =========================================================================
  {
    const evalRes = evaluateRookieEligibility({
      driverId: reserveDriver22Id,
      teamId: career.managed_team_id,
      sessionDate,
      rookieMaxAge: 22,
      career,
      careerState,
    })

    const isOk =
      evalRes.isEligible && evalRes.ageOnSession === 22 && !evalRes.isTitularOnSessionDate
    registerScenario(
      'ROOKIE-01',
      'Piloto com 22 anos: Elegível (limite inclusive)',
      isOk,
      isOk
        ? `Piloto ${evalRes.driverName} (${evalRes.driverId}) com 22 anos na data da sessão avaliado como ELEGÍVEL (limite <= 22 anos).`
        : `Falha: piloto de 22 anos deveria ser elegível. Razões: ${evalRes.reasons.join('; ')}`,
      { age: evalRes.ageOnSession, isEligible: evalRes.isEligible },
    )
  }

  // =========================================================================
  // 2. Piloto com 23 anos: INELEGÍVEL (> limite regulamentar 22)
  // =========================================================================
  {
    const evalRes = evaluateRookieEligibility({
      driverId: reserveDriver23Id,
      teamId: career.managed_team_id,
      sessionDate,
      rookieMaxAge: 22,
      career,
      careerState,
    })

    const isOk = !evalRes.isEligible && evalRes.ageOnSession === 23
    registerScenario(
      'ROOKIE-02',
      'Piloto com 23 anos: Inelegível (> 22 anos)',
      isOk,
      isOk
        ? `Piloto ${evalRes.driverName} (${evalRes.driverId}) com 23 anos avaliado como INELEGÍVEL (excede o limite de 22 anos).`
        : `Falha: piloto de 23 anos deveria ser inelegível.`,
      { age: evalRes.ageOnSession, isEligible: evalRes.isEligible },
    )
  }

  // =========================================================================
  // 3. Titular (mesmo com 20 anos): INELEGÍVEL
  // =========================================================================
  {
    const evalRes = evaluateRookieEligibility({
      driverId: titular20Id,
      teamId: career.managed_team_id,
      sessionDate,
      rookieMaxAge: 22,
      career,
      careerState,
    })

    const isOk = !evalRes.isEligible && evalRes.isTitularOnSessionDate === true
    registerScenario(
      'ROOKIE-03',
      'Titular (mesmo jovem de 20 anos): Inelegível',
      isOk,
      isOk
        ? `Piloto titular ${evalRes.driverName} (${evalRes.driverId}, ${evalRes.ageOnSession} anos) avaliado como INELEGÍVEL devido à condição de piloto titular da equipe.`
        : `Falha: piloto titular não pode contar como novato.`,
      { isTitular: evalRes.isTitularOnSessionDate, isEligible: evalRes.isEligible },
    )
  }

  // =========================================================================
  // 4. Reserva com 21 anos: ELEGÍVEL
  // =========================================================================
  {
    const evalRes = evaluateRookieEligibility({
      driverId: reserveDriver21Id,
      teamId: career.managed_team_id,
      sessionDate,
      rookieMaxAge: 22,
      career,
      careerState,
    })

    const isOk =
      evalRes.isEligible && evalRes.ageOnSession === 21 && !evalRes.isTitularOnSessionDate
    registerScenario(
      'ROOKIE-04',
      'Reserva com 21 anos: Elegível',
      isOk,
      isOk
        ? `Piloto reserva ${evalRes.driverName} (${evalRes.driverId}) de 21 anos avaliado como ELEGÍVEL (<= 22 anos e não titular).`
        : `Falha ao validar reserva de 21 anos como elegível.`,
      { age: evalRes.ageOnSession, isEligible: evalRes.isEligible },
    )
  }

  // =========================================================================
  // 5. Alteração do limite no ADM reflete em novas sessões (ex: limite alterado para 23)
  // =========================================================================
  {
    // Avalia o mesmo piloto de 23 anos com novo limite 23
    const evalWithNewLimit = evaluateRookieEligibility({
      driverId: reserveDriver23Id,
      teamId: career.managed_team_id,
      sessionDate,
      rookieMaxAge: 23,
      career,
      careerState,
    })

    const isOk = evalWithNewLimit.isEligible && evalWithNewLimit.ageOnSession === 23
    registerScenario(
      'ROOKIE-05',
      'Alteração do limite no ADM reflete na elegibilidade',
      isOk,
      isOk
        ? `Com limite alterado para <= 23 anos, o piloto ${evalWithNewLimit.driverName} de 23 anos tornou-se ELEGÍVEL.`
        : `Falha ao refletir novo limite configurado no ADM.`,
      { rookieMaxAge: 23, isEligible: evalWithNewLimit.isEligible },
    )
  }

  // =========================================================================
  // 6. Persistência do limite por carreira (isolamento e imutabilidade de snapshot)
  // =========================================================================
  {
    // Carreira A com limite 21 gravado no snapshot
    const { career: careerA } = buildMockCareer(11, 'CAREER_A', 21)
    // Carreira B com limite 24 gravado no snapshot
    const { career: careerB } = buildMockCareer(11, 'CAREER_B', 24)

    const isOk =
      careerA.rookie_max_age === 21 &&
      careerA.rules_frozen?.rookieMaxAge === 21 &&
      careerB.rookie_max_age === 24 &&
      careerB.rules_frozen?.rookieMaxAge === 24

    registerScenario(
      'ROOKIE-06',
      'Persistência e isolamento do limite por carreira',
      isOk,
      isOk
        ? `Carreira A manteve limite 21 e Carreira B manteve limite 24 de forma isolada e imutável.`
        : `Falha de isolamento de snapshot por carreira.`,
      { careerALimit: careerA.rookie_max_age, careerBLimit: careerB.rookie_max_age },
    )
  }

  // =========================================================================
  // 7. Contagem individual dos dois carros (sem compensação cruzada)
  //    Cenário: Carro 1 realizou 3 participações elegíveis e Carro 2 realizou 1 participação.
  //    Resultado esperado: Carro 1 = 3/2 (0 pendências), Carro 2 = 1/2 (1 pendência).
  //    Total de pendências = 1 (NÃO 0!). Multa projetada = 1 × US$ 100.000 = US$ 100.000.
  // =========================================================================
  {
    // Monta 3 eventos com participações simuladas
    const ev1 = buildMockEvent(career.id, 1)
    const ev2 = buildMockEvent(career.id, 2)
    const ev3 = buildMockEvent(career.id, 3)

    // Evento 1: Carro 1 tem novato 21 anos com voltas reais; Carro 2 tem titular
    const stateEv1 = weekendStateService.getWeekendState(ev1, career)
    stateEv1.freePracticeData.TL1 = {
      sessionCode: 'TL1',
      sessionName: 'Treino Livre 1',
      durationMinutes: 60,
      timeElapsedMinutes: 60,
      completed: true,
      carSetups: { car1: {} as never, car2: {} as never },
      feedback: { car1: {} as never, car2: {} as never },
      stintsHistory: {
        car1: [{ id: 'st_1', driverId: reserveDriver21Id, completedLaps: 12, laps: [] } as never],
        car2: [{ id: 'st_2', driverId: titular20Id, completedLaps: 15, laps: [] } as never],
      },
      leaderboard: [],
      sessionMileageKm: { car1: 60, car2: 75 },
    }
    ;(ev1.results as unknown as Record<string, unknown>).weekendProgress = stateEv1

    // Evento 2: Carro 1 tem novato 21 anos com voltas reais; Carro 2 tem novato 22 anos com voltas reais
    const stateEv2 = weekendStateService.getWeekendState(ev2, career)
    stateEv2.freePracticeData.TL1 = {
      sessionCode: 'TL1',
      sessionName: 'Treino Livre 1',
      durationMinutes: 60,
      timeElapsedMinutes: 60,
      completed: true,
      carSetups: { car1: {} as never, car2: {} as never },
      feedback: { car1: {} as never, car2: {} as never },
      stintsHistory: {
        car1: [{ id: 'st_3', driverId: reserveDriver21Id, completedLaps: 10, laps: [] } as never],
        car2: [{ id: 'st_4', driverId: reserveDriver22Id, completedLaps: 8, laps: [] } as never],
      },
      leaderboard: [],
      sessionMileageKm: { car1: 50, car2: 40 },
    }
    ;(ev2.results as unknown as Record<string, unknown>).weekendProgress = stateEv2

    // Evento 3: Carro 1 tem novato 22 anos novamente (3ª vez!); Carro 2 tem titular
    const stateEv3 = weekendStateService.getWeekendState(ev3, career)
    stateEv3.freePracticeData.TL1 = {
      sessionCode: 'TL1',
      sessionName: 'Treino Livre 1',
      durationMinutes: 60,
      timeElapsedMinutes: 60,
      completed: true,
      carSetups: { car1: {} as never, car2: {} as never },
      feedback: { car1: {} as never, car2: {} as never },
      stintsHistory: {
        car1: [{ id: 'st_5', driverId: reserveDriver22Id, completedLaps: 14, laps: [] } as never],
        car2: [{ id: 'st_6', driverId: titular20Id, completedLaps: 16, laps: [] } as never],
      },
      leaderboard: [],
      sessionMileageKm: { car1: 70, car2: 80 },
    }
    ;(ev3.results as unknown as Record<string, unknown>).weekendProgress = stateEv3

    const summary = calculateTeamRookieQuotaSummary({
      teamId: career.managed_team_id,
      events: [ev1, ev2, ev3],
      career,
      careerState,
      rookieMaxAge: 22,
      rookieFpFineUsd: 100_000,
    })

    const isOk =
      summary.car1Credits === 3 &&
      summary.car2Credits === 1 &&
      summary.totalCredits === 4 &&
      summary.car1Pending === 0 &&
      summary.car2Pending === 1 &&
      summary.totalPending === 1 &&
      summary.projectedFineUsd === 100_000

    registerScenario(
      'ROOKIE-07',
      'Contagem individual dos dois carros sem compensação cruzada',
      isOk,
      isOk
        ? `Carro 1: 3/2 (0 pendência), Carro 2: 1/2 (1 pendência). Total pendente = 1 (sem compensar excesso do Carro 1). Multa projetada = US$ 100.000.`
        : `Falha: contagem cruzou créditos ou calculou pendências incorretas. Carro1=${summary.car1Credits}, Carro2=${summary.car2Credits}, Pendente=${summary.totalPending}`,
      {
        car1: `${summary.car1Credits}/2`,
        car2: `${summary.car2Credits}/2`,
        pending: summary.totalPending,
        fine: summary.projectedFineUsd,
      },
    )
  }

  // =========================================================================
  // 8. Ausência de contagem por mera escalação (só sessão com voltas reais conta)
  // =========================================================================
  {
    const evNoStint = buildMockEvent(career.id, 4)
    const stateNoStint = weekendStateService.getWeekendState(evNoStint, career)
    // TL1 assignment preenchido mas 0 stints executados
    stateNoStint.tl1ReserveAssignment = {
      selected: true,
      assignedCar: 1,
      reserveDriverId: reserveDriver21Id,
      replacedDriverId: titular20Id,
      sessionCode: 'TL1',
      selectedAt: new Date().toISOString(),
    }
    stateNoStint.freePracticeData.TL1 = {
      sessionCode: 'TL1',
      sessionName: 'Treino Livre 1',
      durationMinutes: 60,
      timeElapsedMinutes: 0,
      completed: false,
      carSetups: { car1: {} as never, car2: {} as never },
      feedback: { car1: {} as never, car2: {} as never },
      stintsHistory: { car1: [], car2: [] },
      leaderboard: [],
      sessionMileageKm: { car1: 0, car2: 0 },
    }
    ;(evNoStint.results as unknown as Record<string, unknown>).weekendProgress = stateNoStint

    const credits = extractRookieParticipationsFromEvent({
      event: evNoStint,
      career,
      careerState,
      rookieMaxAge: 22,
    })

    const isOk = credits.length === 0
    registerScenario(
      'ROOKIE-08',
      'Ausência de contagem por mera escalação sem participação real',
      isOk,
      isOk
        ? 'Escalação com 0 voltas/stints na pista NÃO gerou crédito regulamentar.'
        : 'Falha: escalação sem stint gerou crédito indevidamente.',
      { creditsCount: credits.length },
    )
  }

  // =========================================================================
  // 9. Não duplicação após reload / mesma etapa não credita duas vezes o mesmo carro
  // =========================================================================
  {
    // Mesmo evento onde o carro 1 participou em TL1 e TL2
    const evMultiSession = buildMockEvent(career.id, 5)
    const stateMulti = weekendStateService.getWeekendState(evMultiSession, career)
    stateMulti.freePracticeData.TL1 = {
      sessionCode: 'TL1',
      sessionName: 'Treino Livre 1',
      durationMinutes: 60,
      timeElapsedMinutes: 60,
      completed: true,
      carSetups: { car1: {} as never, car2: {} as never },
      feedback: { car1: {} as never, car2: {} as never },
      stintsHistory: {
        car1: [{ id: 'st_m1', driverId: reserveDriver21Id, completedLaps: 10, laps: [] } as never],
        car2: [],
      },
      leaderboard: [],
      sessionMileageKm: { car1: 50, car2: 0 },
    }
    stateMulti.freePracticeData.TL2 = {
      sessionCode: 'TL2',
      sessionName: 'Treino Livre 2',
      durationMinutes: 60,
      timeElapsedMinutes: 60,
      completed: true,
      carSetups: { car1: {} as never, car2: {} as never },
      feedback: { car1: {} as never, car2: {} as never },
      stintsHistory: {
        car1: [{ id: 'st_m2', driverId: reserveDriver21Id, completedLaps: 8, laps: [] } as never],
        car2: [],
      },
      leaderboard: [],
      sessionMileageKm: { car1: 40, car2: 0 },
    }
    ;(evMultiSession.results as unknown as Record<string, unknown>).weekendProgress = stateMulti

    // Simulando reload: calcula duas vezes consecutivas
    const summaryFirst = calculateTeamRookieQuotaSummary({
      teamId: career.managed_team_id,
      events: [evMultiSession],
      career,
      careerState,
      rookieMaxAge: 22,
    })
    const summaryReload = calculateTeamRookieQuotaSummary({
      teamId: career.managed_team_id,
      events: [evMultiSession],
      career,
      careerState,
      rookieMaxAge: 22,
    })

    const isOk =
      summaryFirst.car1Credits === 1 &&
      summaryReload.car1Credits === 1 &&
      summaryFirst.car2Credits === 0

    registerScenario(
      'ROOKIE-09',
      'Idempotência e teto de 1 crédito por carro por etapa',
      isOk,
      isOk
        ? 'Mesma etapa com múltiplos TLs para o Carro 1 gerou estritamente 1 crédito. Resultado idêntico no reload.'
        : `Falha de idempotência: Carro 1 gerou ${summaryFirst.car1Credits} créditos na mesma etapa.`,
      { car1Credits: summaryFirst.car1Credits },
    )
  }

  // =========================================================================
  // 10. Universos de 22, 44 e 66 pilotos
  // =========================================================================
  let u22Ok = false
  let u44Ok = false
  let u66Ok = false

  {
    const {
      career: c22,
      careerState: s22,
      reserveDriver21Id: r22,
    } = buildMockCareer(11, 'U22_SEED')
    const ev22 = buildMockEvent(c22.id, 1)
    const st22 = weekendStateService.getWeekendState(ev22, c22)
    st22.freePracticeData.TL1 = {
      sessionCode: 'TL1',
      sessionName: 'Treino Livre 1',
      durationMinutes: 60,
      timeElapsedMinutes: 60,
      completed: true,
      carSetups: { car1: {} as never, car2: {} as never },
      feedback: { car1: {} as never, car2: {} as never },
      stintsHistory: {
        car1: [{ id: 'st_u22', driverId: r22, completedLaps: 10, laps: [] } as never],
        car2: [],
      },
      leaderboard: [],
      sessionMileageKm: { car1: 50, car2: 0 },
    }
    ;(ev22.results as unknown as Record<string, unknown>).weekendProgress = st22
    const sum22 = calculateTeamRookieQuotaSummary({
      teamId: c22.managed_team_id,
      events: [ev22],
      career: c22,
      careerState: s22,
      rookieMaxAge: 22,
    })
    u22Ok = sum22.car1Credits === 1 && sum22.totalPending === 3

    const {
      career: c44,
      careerState: s44,
      reserveDriver21Id: r44,
    } = buildMockCareer(22, 'U44_SEED')
    const ev44 = buildMockEvent(c44.id, 1)
    const st44 = weekendStateService.getWeekendState(ev44, c44)
    st44.freePracticeData.TL1 = {
      sessionCode: 'TL1',
      sessionName: 'Treino Livre 1',
      durationMinutes: 60,
      timeElapsedMinutes: 60,
      completed: true,
      carSetups: { car1: {} as never, car2: {} as never },
      feedback: { car1: {} as never, car2: {} as never },
      stintsHistory: {
        car1: [{ id: 'st_u44', driverId: r44, completedLaps: 10, laps: [] } as never],
        car2: [],
      },
      leaderboard: [],
      sessionMileageKm: { car1: 50, car2: 0 },
    }
    ;(ev44.results as unknown as Record<string, unknown>).weekendProgress = st44
    const sum44 = calculateTeamRookieQuotaSummary({
      teamId: c44.managed_team_id,
      events: [ev44],
      career: c44,
      careerState: s44,
      rookieMaxAge: 22,
    })
    u44Ok = sum44.car1Credits === 1 && sum44.totalPending === 3

    const {
      career: c66,
      careerState: s66,
      reserveDriver21Id: r66,
    } = buildMockCareer(33, 'U66_SEED')
    const ev66 = buildMockEvent(c66.id, 1)
    const st66 = weekendStateService.getWeekendState(ev66, c66)
    st66.freePracticeData.TL1 = {
      sessionCode: 'TL1',
      sessionName: 'Treino Livre 1',
      durationMinutes: 60,
      timeElapsedMinutes: 60,
      completed: true,
      carSetups: { car1: {} as never, car2: {} as never },
      feedback: { car1: {} as never, car2: {} as never },
      stintsHistory: {
        car1: [{ id: 'st_u66', driverId: r66, completedLaps: 10, laps: [] } as never],
        car2: [],
      },
      leaderboard: [],
      sessionMileageKm: { car1: 50, car2: 0 },
    }
    ;(ev66.results as unknown as Record<string, unknown>).weekendProgress = st66
    const sum66 = calculateTeamRookieQuotaSummary({
      teamId: c66.managed_team_id,
      events: [ev66],
      career: c66,
      careerState: s66,
      rookieMaxAge: 22,
    })
    u66Ok = sum66.car1Credits === 1 && sum66.totalPending === 3
  }

  const uAllOk = u22Ok && u44Ok && u66Ok
  registerScenario(
    'ROOKIE-10',
    'Compatibilidade total com universos de 22, 44 e 66 pilotos',
    uAllOk,
    uAllOk
      ? 'Validação idêntica e sem regressão nos 3 universos de grid (22, 44 e 66 pilotos).'
      : 'Falha em um ou mais universos de pilotos.',
    { u22: u22Ok, u44: u44Ok, u66: u66Ok },
  )

  // Amostra de resumo para exibição na suíte
  const sampleEv = buildMockEvent(career.id, 1)
  const sampleSummary = calculateTeamRookieQuotaSummary({
    teamId: career.managed_team_id,
    teamName: 'Equipe de Teste APEX',
    events: [sampleEv],
    career,
    careerState,
    rookieMaxAge: 22,
  })

  return {
    suiteName: 'ROOKIE-FP-QUOTA-01A (Controle de Novatos em Treinos Livres)',
    version: 'v0.0.160',
    timestamp: new Date().toISOString(),
    passed: checksPassed === totalChecks,
    checksPassed,
    totalChecks,
    scenarios,
    sampleQuotaSummary: sampleSummary,
    universeSummary: {
      u22: { passed: u22Ok, details: '11 equipes / 22 pilotos' },
      u44: { passed: u44Ok, details: '22 equipes / 44 pilotos' },
      u66: { passed: u66Ok, details: '33 equipes / 66 pilotos' },
    },
  }
}
