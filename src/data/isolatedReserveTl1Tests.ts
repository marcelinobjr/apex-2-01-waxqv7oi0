// src/data/isolatedReserveTl1Tests.ts
/**
 * APEX GP MANAGER 2.0 — RESERVE-TL1-01A
 * Suíte de Aceite e Homologação do Piloto Reserva no Treino Livre 1 (TL1).
 *
 * Cenários Determinísticos (sem PocketBase real, sem rede):
 *  a) Seleção no Carro 1: assignment gravado, reserva no cockpit 1 somente em TL1
 *  b) Seleção no Carro 2: assignment gravado, reserva no cockpit 2 somente em TL1
 *  c) Ausência de reserva: opção indisponível / nada gravado, titulares normais
 *  d) Bloqueio após início do TL1: tentativa de alterar após BRIEFING ou após stints registrados é recusada e preserva o estado
 *  e) Persistência / idempotência: salvar e recarregar mantém a escolha bit a bit; aplicar duas vezes não duplica nem corrompe
 *  f) Preservação dos titulares: contracts_ledger intacto, papel RESERVE intacto, sem promoção
 *  g) Universos 22/44/66: validação nos três tamanhos de campeonato regulamentares
 *  h) Isolamento de sessões: Sprint, classificação (Q1-Q3 / SQ1-SQ3) e GP mantêm estritamente os titulares inscritos
 */

import { teams, drivers, engines, circuits } from '@/data/game'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { WeekendProgressState } from '@/services/weekendModel'
import { weekendStateService } from '@/services/weekendStateService'
import { resolveTeamLineup, resolveDriverTeamStatus } from '@/services/lineupResolver'
import type { DriverContractRecord } from '@/services/driverMarketService'
import type { SeasonEventRecord } from '@/services/teamManagement'
import pb from '@/lib/pocketbase/client'
import type { CarComponentRecord } from '@/services/teamManagement'
import type { CareerReceiptRecord } from '@/services/career'

export interface ReserveTl1ScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface ReserveTl1AcceptanceReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: ReserveTl1ScenarioResult[]
  universeSummary: {
    u22: { passed: boolean; details: string }
    u44: { passed: boolean; details: string }
    u66: { passed: boolean; details: string }
  }
  stintCalculations?: {
    titularBestLapS: number
    reserveBestLapS: number
    deltaBestLapS: number
    reserveAuthorName: string
    reserveDriverId: string
    titularDriverId: string
    isReserveSnapshot: boolean
    tl2TitularRestored: boolean
  }
}

function buildMockCareer(
  teamCount: 11 | 22 | 33,
  seed: string,
): {
  career: CareerRecord
  careerState: CareerStateRecord
  contracts: DriverContractRecord[]
  reserveDriverId: string
} {
  const configs = Array.from({ length: teamCount }, (_, i) => {
    const teamIdx = i + 1
    const teamObj = teams[i % teams.length]
    const tId = teamObj ? teamObj.id : `team_${String(teamIdx).padStart(2, '0')}`
    const d1 = drivers[i * 2]?.id || `driver_${String(teamIdx * 2 - 1).padStart(4, '0')}`
    const d2 = drivers[i * 2 + 1]?.id || `driver_${String(teamIdx * 2).padStart(4, '0')}`
    return {
      teamId: tId,
      teamName: teamObj ? teamObj.nome : `Equipe GP ${teamIdx}`,
      teamCode: teamObj ? teamObj.codigo : `E${String(teamIdx).padStart(2, '0')}`,
      driver1Id: d1,
      driver2Id: d2,
      engineId: engines[i % engines.length]?.id || 'eng_ferrari',
      powerFactor: 100,
    }
  })

  const universeType = teamCount === 11 ? '22' : teamCount === 22 ? '44' : '66'

  // Reserva canônico habilitado (PRE_EXISTING_F1, ex: Felipe Drugovich pil_0022 / driver_0022)
  const reserveDriver =
    drivers.find((d) => d.id === 'pil_0022' || d.id === 'driver_0022') ||
    drivers[drivers.length - 1]
  const reserveDriverId = reserveDriver.id

  const managedTeamId = configs[0].teamId
  const d1Id = configs[0].driver1Id
  const d2Id = configs[0].driver2Id

  const career: CareerRecord = {
    id: `career_reserve_tl1_${teamCount}_${seed}`,
    user_id: 'user_qa_reserve_tl1',
    name: `Carreira Piloto Reserva TL1 ${teamCount} Equipes`,
    initial_year: 2026,
    current_year: 2026,
    universe_type: universeType,
    manager_archetype_id: 'engenheiro',
    managed_team_id: managedTeamId,
    managed_team_power_factor: 100,
    master_seed: seed,
    rules_frozen: { rulesetVersion: '2026.1_PROVISIONAL' } as never,
    teams_config_frozen: configs,
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const careerState: CareerStateRecord = {
    id: `state_${career.id}`,
    career_id: career.id,
    user_id: career.user_id,
    cash_balance: 50000000,
    cost_cap_budget: 135000000,
    cost_cap_spent: 20000000,
    team_morale: 85,
    sponsor_income_annual: 75000000,
    contracts_ledger: {
      driver1: { driverId: d1Id, salaryAnnual: 18000000, durationYears: 2 },
      driver2: { driverId: d2Id, salaryAnnual: 12000000, durationYears: 1 },
      reserveDriver: { driverId: reserveDriverId, salaryAnnual: 2500000, durationYears: 1 },
      engineSupplier: { engineId: configs[0].engineId, costAnnual: 15000000, durationYears: 3 },
    },
    facilities_state: {
      simulator: 3,
      operations_center: 3,
    },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const contracts: DriverContractRecord[] = [
    {
      id: `cnt_p1_${career.id}`,
      career_id: career.id,
      user_id: career.user_id,
      driver_id: d1Id,
      team_id: managedTeamId,
      role: 'PRIMARY_1',
      start_season: 2026,
      end_season: 2027,
      salary_annual: 18000000,
      contract_status: 'ACTIVE',
      source: 'INITIAL_SETUP',
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    },
    {
      id: `cnt_p2_${career.id}`,
      career_id: career.id,
      user_id: career.user_id,
      driver_id: d2Id,
      team_id: managedTeamId,
      role: 'PRIMARY_2',
      start_season: 2026,
      end_season: 2026,
      salary_annual: 12000000,
      contract_status: 'ACTIVE',
      source: 'INITIAL_SETUP',
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    },
    {
      id: `cnt_res_${career.id}`,
      career_id: career.id,
      user_id: career.user_id,
      driver_id: reserveDriverId,
      team_id: managedTeamId,
      role: 'RESERVE',
      start_season: 2026,
      end_season: 2026,
      salary_annual: 2500000,
      contract_status: 'ACTIVE',
      source: 'PLAYER_SIGNING',
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    },
  ]

  return { career, careerState, contracts, reserveDriverId }
}

function buildMockEvent(
  careerId: string,
  format: 'CONVENTIONAL' | 'SPRINT' = 'CONVENTIONAL',
): SeasonEventRecord {
  const circuit = circuits[0]
  return {
    id: `event_tl1_qa_${careerId}`,
    career_id: careerId,
    season_id: `season_${careerId}`,
    user_id: 'user_mock_tl1',
    round: 1,
    track_name: circuit.nome,
    country_code: circuit.pais,
    circuit_id: circuit.id,
    status: 'SCHEDULED',
    weekend_format: format,
    weather: {
      condition: 'SECO',
      airTempC: 24,
      trackTempC: 32,
    },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }
}

export async function executeReserveTl1TestSuite(): Promise<ReserveTl1AcceptanceReport> {
  const scenarios: ReserveTl1ScenarioResult[] = []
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

  // Universo padrão de 11 equipes (22 pilotos)
  const { career, careerState, contracts, reserveDriverId } = buildMockCareer(11, 'SEED_TL1_QA')
  const event = buildMockEvent(career.id)
  const initialState = weekendStateService.getWeekendState(event, career)

  const d1Id = career.teams_config_frozen![0].driver1Id
  const d2Id = career.teams_config_frozen![0].driver2Id

  // =========================================================================
  // a) Seleção no Carro 1: assignment gravado, reserva no cockpit 1 somente em TL1
  // =========================================================================
  {
    const stateCopy = JSON.parse(JSON.stringify(initialState)) as WeekendProgressState
    const updated = weekendStateService.setTl1ReserveDriverAssignment(stateCopy, career, {
      selected: true,
      assignedCar: 1,
      reserveDriverId,
      replacedDriverId: d1Id,
    })

    const assign = updated.tl1ReserveAssignment
    const isOk =
      assign?.selected === true &&
      assign?.assignedCar === 1 &&
      assign?.reserveDriverId === reserveDriverId &&
      assign?.replacedDriverId === d1Id &&
      assign?.sessionCode === 'TL1'

    registerScenario(
      'SC-A',
      'Seleção no Carro 1 (TL1)',
      isOk,
      isOk
        ? `Reserva ${reserveDriverId} alocado com sucesso no Carro 1 para a sessão TL1 (substituindo titular ${d1Id}).`
        : 'Falha ao registrar alocação do Carro 1 para TL1.',
      { assignedCar: assign?.assignedCar, reserveDriverId: assign?.reserveDriverId },
    )
  }

  // =========================================================================
  // b) Seleção no Carro 2: assignment gravado, reserva no cockpit 2 somente em TL1
  // =========================================================================
  {
    const stateCopy = JSON.parse(JSON.stringify(initialState)) as WeekendProgressState
    const updated = weekendStateService.setTl1ReserveDriverAssignment(stateCopy, career, {
      selected: true,
      assignedCar: 2,
      reserveDriverId,
      replacedDriverId: d2Id,
    })

    const assign = updated.tl1ReserveAssignment
    const isOk =
      assign?.selected === true &&
      assign?.assignedCar === 2 &&
      assign?.reserveDriverId === reserveDriverId &&
      assign?.replacedDriverId === d2Id &&
      assign?.sessionCode === 'TL1'

    registerScenario(
      'SC-B',
      'Seleção no Carro 2 (TL1)',
      isOk,
      isOk
        ? `Reserva ${reserveDriverId} alocado com sucesso no Carro 2 para a sessão TL1 (substituindo titular ${d2Id}).`
        : 'Falha ao registrar alocação do Carro 2 para TL1.',
      { assignedCar: assign?.assignedCar, reserveDriverId: assign?.reserveDriverId },
    )
  }

  // =========================================================================
  // c) Ausência de reserva: opção indisponível / nada gravado, titulares normais
  // =========================================================================
  {
    // Carreira sem reserva no ledger nem nos contratos
    const careerNoRes: CareerRecord = {
      ...career,
      id: 'career_no_res_test',
    }
    const stateNoRes: CareerStateRecord = {
      ...careerState,
      career_id: careerNoRes.id,
      contracts_ledger: {
        ...careerState.contracts_ledger,
        reserveDriver: null,
      },
    }

    const lineup = resolveTeamLineup(careerNoRes.managed_team_id, careerNoRes, [], stateNoRes)
    const hasEligibleReserve = Boolean(lineup.reserveDriver)

    // Se o manager não selecionar ninguém, default permanece sem assignment
    const stateCopy = JSON.parse(JSON.stringify(initialState)) as WeekendProgressState
    const unselectedState = weekendStateService.setTl1ReserveDriverAssignment(
      stateCopy,
      careerNoRes,
      {
        selected: false,
      },
    )

    const isOk =
      !hasEligibleReserve &&
      unselectedState.tl1ReserveAssignment?.selected === false &&
      unselectedState.tl1ReserveAssignment?.assignedCar === null

    registerScenario(
      'SC-C',
      'Ausência de piloto reserva e estado default',
      isOk,
      isOk
        ? 'Equipe sem reserva elegível identificada corretamente via resolveTeamLineup (hasEligibleReserve=false) e assignment permanece desativado por padrão.'
        : 'Falha: reserva detectado indevidamente ou assignment ativado.',
      { hasEligibleReserve, selected: unselectedState.tl1ReserveAssignment?.selected },
    )
  }

  // =========================================================================
  // d) Bloqueio após início do TL1: tentativa de alterar após BRIEFING ou após stints registrados
  // =========================================================================
  {
    let blockStageOk = false
    let blockStintsOk = false

    // D.1: Bloqueio quando etapa avançou além de BRIEFING (ex: 'TL1')
    try {
      const stateAdvanced = JSON.parse(JSON.stringify(initialState)) as WeekendProgressState
      stateAdvanced.currentStage = 'TL1'
      weekendStateService.setTl1ReserveDriverAssignment(stateAdvanced, career, {
        selected: true,
        assignedCar: 1,
        reserveDriverId,
      })
    } catch {
      blockStageOk = true
    }

    // D.2: Bloqueio quando etapa ainda é BRIEFING mas stints foram registrados
    try {
      const stateWithStints = JSON.parse(JSON.stringify(initialState)) as WeekendProgressState
      stateWithStints.currentStage = 'BRIEFING'
      stateWithStints.freePracticeData = {
        ...stateWithStints.freePracticeData,
        TL1: {
          sessionCode: 'TL1',
          sessionName: 'Treino Livre 1',
          durationMinutes: 60,
          timeElapsedMinutes: 10,
          completed: false,
          carSetups: { car1: {} as never, car2: {} as never },
          feedback: { car1: {} as never, car2: {} as never },
          stintsHistory: {
            car1: [{ stintNumber: 1, laps: 5 } as never],
            car2: [],
          },
          leaderboard: [],
          sessionMileageKm: { car1: 25, car2: 0 },
        },
      }
      weekendStateService.setTl1ReserveDriverAssignment(stateWithStints, career, {
        selected: true,
        assignedCar: 1,
        reserveDriverId,
      })
    } catch {
      blockStintsOk = true
    }

    const isOk = blockStageOk && blockStintsOk
    registerScenario(
      'SC-D',
      'Bloqueio estrito pós-início do TL1',
      isOk,
      isOk
        ? 'Tentativa de alteração de piloto reserva após início do TL1 ou após registro de stints foi estritamente recusada com exceção regulamentar.'
        : `Falha no bloqueio: blockStage=${blockStageOk}, blockStints=${blockStintsOk}`,
      { blockStageOk, blockStintsOk },
    )
  }

  // =========================================================================
  // e) Persistência / idempotência: salvar e recarregar mantém escolha bit a bit; aplicar 2x não duplica
  // =========================================================================
  {
    const stateCopy = JSON.parse(JSON.stringify(initialState)) as WeekendProgressState
    const firstApply = weekendStateService.setTl1ReserveDriverAssignment(stateCopy, career, {
      selected: true,
      assignedCar: 1,
      reserveDriverId,
      replacedDriverId: d1Id,
    })

    const serialized = JSON.stringify(firstApply)
    const deserialized = JSON.parse(serialized) as WeekendProgressState

    // Segunda aplicação idêntica
    const secondApply = weekendStateService.setTl1ReserveDriverAssignment(deserialized, career, {
      selected: true,
      assignedCar: 1,
      reserveDriverId,
      replacedDriverId: d1Id,
    })

    const isIdentical =
      JSON.stringify(deserialized.tl1ReserveAssignment) ===
      JSON.stringify(firstApply.tl1ReserveAssignment)

    const isIdempotent =
      secondApply.tl1ReserveAssignment?.selected === true &&
      secondApply.tl1ReserveAssignment?.assignedCar === 1 &&
      secondApply.tl1ReserveAssignment?.reserveDriverId === reserveDriverId

    const isOk = isIdentical && isIdempotent

    registerScenario(
      'SC-E',
      'Persistência e idempotência bit a bit',
      isOk,
      isOk
        ? 'Estado de alocação preservado de forma estritamente idempotente (sem duplicidade, serialização/desserialização JSON idêntica).'
        : 'Falha na persistência ou idempotência do assignment.',
      { isIdentical, isIdempotent },
    )
  }

  // =========================================================================
  // f) Preservação dos titulares: contracts_ledger intacto, papel RESERVE intacto, sem promoção
  // =========================================================================
  {
    const lineupBefore = resolveTeamLineup(career.managed_team_id, career, contracts, careerState)
    const reserveStatusBefore = resolveDriverTeamStatus(
      reserveDriverId,
      career,
      contracts,
      careerState,
    )

    // Atribuir reserva no TL1
    const stateWithAssignment = JSON.parse(JSON.stringify(initialState)) as WeekendProgressState
    weekendStateService.setTl1ReserveDriverAssignment(stateWithAssignment, career, {
      selected: true,
      assignedCar: 1,
      reserveDriverId,
      replacedDriverId: d1Id,
    })

    // Resolver novamente o lineup e contratos contratuais da equipe
    const lineupAfter = resolveTeamLineup(career.managed_team_id, career, contracts, careerState)
    const reserveStatusAfter = resolveDriverTeamStatus(
      reserveDriverId,
      career,
      contracts,
      careerState,
    )

    const contractsLedgerIntact =
      careerState.contracts_ledger.driver1.driverId === d1Id &&
      careerState.contracts_ledger.driver2.driverId === d2Id &&
      careerState.contracts_ledger.reserveDriver?.driverId === reserveDriverId

    const roleIntact =
      reserveStatusBefore.role === 'RESERVE' &&
      reserveStatusAfter.role === 'RESERVE' &&
      lineupAfter.driver1?.id === lineupBefore.driver1?.id &&
      lineupAfter.driver2?.id === lineupBefore.driver2?.id

    const isOk = contractsLedgerIntact && roleIntact

    registerScenario(
      'SC-F',
      'Preservação integral dos contratos e papel RESERVE (sem promoção)',
      isOk,
      isOk
        ? 'contracts_ledger e contratos ativos permaneceram 100% inalterados; piloto reserva manteve papel RESERVE sem promoção indevida a titular.'
        : 'Falha: contratos_ledger modificado ou piloto reserva foi promovido indevidamente.',
      { contractsLedgerIntact, roleIntact },
    )
  }

  // =========================================================================
  // g) Universos 22/44/66: validação nos três tamanhos de campeonato
  // =========================================================================
  const universeResults: {
    u22: { passed: boolean; details: string }
    u44: { passed: boolean; details: string }
    u66: { passed: boolean; details: string }
  } = {
    u22: { passed: false, details: '' },
    u44: { passed: false, details: '' },
    u66: { passed: false, details: '' },
  }

  const testUniverses: Array<{
    size: 22 | 44 | 66
    teamCount: 11 | 22 | 33
    key: 'u22' | 'u44' | 'u66'
  }> = [
    { size: 22, teamCount: 11, key: 'u22' },
    { size: 44, teamCount: 22, key: 'u44' },
    { size: 66, teamCount: 33, key: 'u66' },
  ]

  let allUniversesOk = true
  for (const u of testUniverses) {
    const uData = buildMockCareer(u.teamCount, `SEED_${u.size}`)
    const uEvent = buildMockEvent(uData.career.id)
    const uState = weekendStateService.getWeekendState(uEvent, uData.career)

    const uUpdated = weekendStateService.setTl1ReserveDriverAssignment(uState, uData.career, {
      selected: true,
      assignedCar: 2,
      reserveDriverId: uData.reserveDriverId,
      replacedDriverId: uData.career.teams_config_frozen![0].driver2Id,
    })

    const uLineup = resolveTeamLineup(
      uData.career.managed_team_id,
      uData.career,
      uData.contracts,
      uData.careerState,
    )

    const uOk =
      uUpdated.tl1ReserveAssignment?.selected === true &&
      uUpdated.tl1ReserveAssignment?.assignedCar === 2 &&
      uLineup.reserveDriver?.id === uData.reserveDriverId &&
      uData.career.teams_config_frozen!.length === u.teamCount

    if (uOk) {
      universeResults[u.key] = {
        passed: true,
        details: `Universo ${u.size} (${u.teamCount} equipes): reserva ${uData.reserveDriverId} alocado com sucesso no Carro 2 em TL1.`,
      }
    } else {
      allUniversesOk = false
      universeResults[u.key] = {
        passed: false,
        details: `Falha no Universo ${u.size}.`,
      }
    }
  }

  registerScenario(
    'SC-G',
    'Compatibilidade nos Universos 22, 44 e 66 pilotos',
    allUniversesOk,
    allUniversesOk
      ? 'Validação canônica concluída com 100% de sucesso nos universos 22 (11 equipes), 44 (22 equipes) e 66 (33 equipes).'
      : 'Falha em um ou mais universos de campeonato.',
    {
      u22: universeResults.u22.passed,
      u44: universeResults.u44.passed,
      u66: universeResults.u66.passed,
    },
  )

  // =========================================================================
  // h) Isolamento de sessões: Sprint, classificação e GP mantêm estritamente os titulares
  // =========================================================================
  {
    const sprintEvent = buildMockEvent(career.id, 'SPRINT')
    const sprintState = weekendStateService.getWeekendState(sprintEvent, career)

    // Atribuir reserva no TL1
    weekendStateService.setTl1ReserveDriverAssignment(sprintState, career, {
      selected: true,
      assignedCar: 1,
      reserveDriverId,
      replacedDriverId: d1Id,
    })

    // Construir grid oficial do GP e grid da Sprint
    const gpGrid = weekendStateService.buildOfficialGrid(sprintEvent, career, sprintState)
    const sprintGrid = weekendStateService.buildSprintGrid(sprintEvent, career, sprintState)

    // Verificar se os pilotos da equipe do jogador no GP e Sprint são d1Id e d2Id (titulares)
    const playerGpEntries = gpGrid.filter((g) => g.teamId === career.managed_team_id)
    const playerSprintEntries = sprintGrid.filter((g) => g.teamId === career.managed_team_id)

    const gpDrivers = playerGpEntries.map((e) => e.driverId)
    const sprintDrivers = playerSprintEntries.map((e) => e.driverId)

    const reserveNotInGp = !gpDrivers.includes(reserveDriverId)
    const reserveNotInSprint = !sprintDrivers.includes(reserveDriverId)
    const titularsInGp = gpDrivers.includes(d1Id) && gpDrivers.includes(d2Id)
    const titularsInSprint = sprintDrivers.includes(d1Id) && sprintDrivers.includes(d2Id)

    const isOk = reserveNotInGp && reserveNotInSprint && titularsInGp && titularsInSprint

    registerScenario(
      'SC-H',
      'Isolamento estrito de sessões (Sprint, Classificação e GP)',
      isOk,
      isOk
        ? 'Inscrições em GP e Sprint mantêm exclusivamente os pilotos titulares (d1 e d2); piloto reserva participa estritamente da TL1.'
        : 'Falha: piloto reserva encontrado indevidamente no grid de largada da Sprint ou GP.',
      { reserveNotInGp, reserveNotInSprint, titularsInGp, titularsInSprint },
    )
  }

  // =========================================================================
  // i) RESERVE-TL1-01B1: Stint do TL1 calculado com atributos do reserva vs titular
  // =========================================================================
  let titularLap = 0
  let reserveLap = 0
  let measuredDelta = 0
  let resAuthor = ''
  let snapshotOk = false
  let tl2Restored = false

  {
    const circuit = circuits.find((c) => c.id === event.circuit_id) || circuits[0]
    const stateTl1Baseline = weekendStateService.getWeekendState(event, career)
    const baseTyreSetId = stateTl1Baseline.tyreInventory[d1Id][0].id

    // Executa stint baseline com o TITULAR no Carro 1 (sem reserva escalado)
    const { stint: stintTitular } = weekendStateService.runPracticeStint(
      stateTl1Baseline,
      'TL1',
      1,
      d1Id,
      {
        tyreSetId: baseTyreSetId,
        targetLaps: 3,
        setup: {
          aeroWingAngle: 6,
          rideHeight: 5,
          antiRollStiffness: 6,
          camberAngle: 5,
          gearRatioBias: 5,
          brakeBias: 56,
        },
        program: 'RACE_PACE',
      },
      circuit,
      career,
    )

    // Agora escala o RESERVA no Carro 1
    const stateTl1WithReserve = weekendStateService.getWeekendState(event, career)
    weekendStateService.setTl1ReserveDriverAssignment(stateTl1WithReserve, career, {
      selected: true,
      assignedCar: 1,
      reserveDriverId,
      replacedDriverId: d1Id,
    })

    const reserveTyreSetId = stateTl1WithReserve.tyreInventory[d1Id][0].id
    const { stint: stintReserve } = weekendStateService.runPracticeStint(
      stateTl1WithReserve,
      'TL1',
      1,
      reserveDriverId,
      {
        tyreSetId: reserveTyreSetId,
        targetLaps: 3,
        setup: {
          aeroWingAngle: 6,
          rideHeight: 5,
          antiRollStiffness: 6,
          camberAngle: 5,
          gearRatioBias: 5,
          brakeBias: 56,
        },
        program: 'RACE_PACE',
      },
      circuit,
      career,
    )

    titularLap = stintTitular.bestLapS || 0
    reserveLap = stintReserve.bestLapS || 0
    measuredDelta = Math.round((reserveLap - titularLap) * 1000) / 1000
    resAuthor = stintReserve.driverName || stintReserve.driverId
    snapshotOk =
      stintReserve.driverId === reserveDriverId &&
      stintReserve.isReserveDriver === true &&
      stintTitular.driverId === d1Id

    // Comparação numérica: com atributos canônicos diferentes, os tempos diferem
    const timesDiverge = titularLap > 0 && reserveLap > 0 && titularLap !== reserveLap

    registerScenario(
      'SC-I',
      'Cálculo do stint de TL1 com atributos do piloto reserva (RESERVE-TL1-01B1)',
      timesDiverge && snapshotOk,
      timesDiverge && snapshotOk
        ? `Stint do TL1 calculado com sucesso usando os atributos do piloto reserva (${resAuthor}). Titular: ${titularLap.toFixed(3)}s | Reserva: ${reserveLap.toFixed(3)}s | Delta medido: ${measuredDelta >= 0 ? '+' : ''}${measuredDelta.toFixed(3)}s. Snapshot registrou o reserva como autor do stint.`
        : `Falha no cálculo do stint ou no snapshot: titularLap=${titularLap}, reserveLap=${reserveLap}, snapshotOk=${snapshotOk}`,
      {
        titularLap,
        reserveLap,
        deltaS: measuredDelta,
        snapshotDriverId: stintReserve.driverId,
        isReserveSnapshot: stintReserve.isReserveDriver,
      },
    )
  }

  // =========================================================================
  // j) Devolução do cockpit no TL2 e TL3: titular volta a pilotar sem resíduo
  // =========================================================================
  {
    const circuit = circuits.find((c) => c.id === event.circuit_id) || circuits[0]
    const stateTl2 = weekendStateService.getWeekendState(event, career)

    // Escalado no TL1
    weekendStateService.setTl1ReserveDriverAssignment(stateTl2, career, {
      selected: true,
      assignedCar: 1,
      reserveDriverId,
      replacedDriverId: d1Id,
    })

    // No TL2, o piloto efetivo do Carro 1 deve ser d1Id (titular)
    const effTl2 = weekendStateService.resolveEffectiveCockpitDriver(stateTl2, 'TL2', 1, d1Id)
    const effTl3 = weekendStateService.resolveEffectiveCockpitDriver(stateTl2, 'TL3', 1, d1Id)

    // Executa stint no TL2 chamando com d1Id
    const tl2TyreSetId = stateTl2.tyreInventory[d1Id][1].id
    const { stint: stintTl2 } = weekendStateService.runPracticeStint(
      stateTl2,
      'TL2',
      1,
      d1Id,
      {
        tyreSetId: tl2TyreSetId,
        targetLaps: 3,
        setup: {
          aeroWingAngle: 6,
          rideHeight: 5,
          antiRollStiffness: 6,
          camberAngle: 5,
          gearRatioBias: 5,
          brakeBias: 56,
        },
        program: 'RACE_PACE',
      },
      circuit,
      career,
    )

    tl2Restored =
      effTl2.effectiveDriverId === d1Id &&
      effTl2.isReserve === false &&
      effTl3.effectiveDriverId === d1Id &&
      stintTl2.driverId === d1Id &&
      !stintTl2.isReserveDriver

    registerScenario(
      'SC-J',
      'Devolução estrita do cockpit no TL2 e TL3 (titular restaurado)',
      tl2Restored,
      tl2Restored
        ? `Cockpit do Carro 1 restaurado 100% ao titular (${d1Id}) no TL2 e TL3 sem resíduo de substituição. Stint do TL2 executado pelo titular.`
        : 'Falha: resíduo do reserva persistiu no TL2 ou TL3.',
      {
        effTl2Driver: effTl2.effectiveDriverId,
        effTl2IsReserve: effTl2.isReserve,
        stintTl2Driver: stintTl2.driverId,
        stintTl2IsReserve: stintTl2.isReserveDriver,
      },
    )
  }

  // =========================================================================
  // k) Carro 1 e Carro 2 independentes com universos 22, 44 e 66
  // =========================================================================
  {
    let independentCarsOk = true

    for (const u of testUniverses) {
      const uData = buildMockCareer(u.teamCount, `INDEP_SEED_${u.size}`)
      const uEvent = buildMockEvent(uData.career.id)
      const uState = weekendStateService.getWeekendState(uEvent, uData.career)
      const uD1 = uData.career.teams_config_frozen![0].driver1Id
      const uD2 = uData.career.teams_config_frozen![0].driver2Id

      // Aloca no Carro 2 (e Carro 1 permanece com titular)
      weekendStateService.setTl1ReserveDriverAssignment(uState, uData.career, {
        selected: true,
        assignedCar: 2,
        reserveDriverId: uData.reserveDriverId,
        replacedDriverId: uD2,
      })

      const effC1 = weekendStateService.resolveEffectiveCockpitDriver(uState, 'TL1', 1, uD1)
      const effC2 = weekendStateService.resolveEffectiveCockpitDriver(uState, 'TL1', 2, uD2)

      const car1Intact = effC1.effectiveDriverId === uD1 && effC1.isReserve === false
      const car2Reserved =
        effC2.effectiveDriverId === uData.reserveDriverId && effC2.isReserve === true

      if (!car1Intact || !car2Reserved) {
        independentCarsOk = false
      }
    }

    registerScenario(
      'SC-K',
      'Independência entre Carro 1 e Carro 2 nos universos 22, 44 e 66',
      independentCarsOk,
      independentCarsOk
        ? 'Carro 1 e Carro 2 operam de forma 100% independente em todos os universos (substituição no Carro 2 não afeta Carro 1).'
        : 'Falha: contaminação entre cockpits 1 e 2.',
      { independentCarsOk },
    )
  }

  // =========================================================================
  // l) SC-L: Piloto efetivo nos efeitos pós-TL1 (completePracticeSession)
  //
  // Fixture:
  // - Carro 1 titular = DRIVER_A (d1Id), reserva escalado no TL1 = DRIVER_R (reserveDriverId)
  // - Carro 2 titular = DRIVER_B (d2Id), sem substituição
  // Executar TL1 até completePracticeSession. Validar:
  // 1. Carro 1 usa DRIVER_R como piloto efetivo.
  // 2. Carro 2 usa DRIVER_B.
  // 3. PU do Carro 1 recebe km da sessão.
  // 4. ENGINE_USAGE_RECORDED.driver_id = DRIVER_R.
  // 5. AERO_USAGE_RECORDED.driver_id = DRIVER_R, quando aplicável.
  // 6. DRIVER_A não recebe evento pós-sessão daquela participação.
  // 7. Carro 2 permanece associado a DRIVER_B.
  // 8. Chave idempotente do Carro 1 usa a identidade efetiva (contém DRIVER_R).
  // 9. Reprocessar completePracticeSession não duplica km, desgaste, eventos ENGINE nem eventos AERO.
  // 10. Sessão seguinte sem substituição volta a usar DRIVER_A.
  // =========================================================================
  {
    // Backup dos métodos do PocketBase
    const origGetOne = pb.collection('car_components').getOne
    const origGetFullList = pb.collection('car_components').getFullList
    const origUpdate = pb.collection('car_components').update
    const origCreateReceipt = pb.collection('career_receipts').create
    const origGetFullListReceipts = pb.collection('career_receipts').getFullList
    const origGetOneEvent = pb.collection('season_events').getOne
    const origUpdateEvent = pb.collection('season_events').update
    const origAuthStoreRecord = pb.authStore.record

    try {
      ;(pb.authStore as any).record = { id: 'usr_qa_tl1_rsv' }

      const compStore = new Map<string, CarComponentRecord>()
      const receiptStore = new Map<string, CareerReceiptRecord>()

      const sclCareerId = career.id
      const sclManagedTeamId = career.managed_team_id
      const driverA = d1Id
      const driverB = d2Id
      const driverR = reserveDriverId

      // Componentes instalados no Carro 1 e Carro 2
      const compEngineC1: CarComponentRecord = {
        id: 'comp_eng_c1_scl',
        career_id: sclCareerId,
        user_id: 'usr_qa_tl1_rsv',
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
        id: 'comp_floor_c1_scl',
        career_id: sclCareerId,
        user_id: 'usr_qa_tl1_rsv',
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
        id: 'comp_eng_c2_scl',
        career_id: sclCareerId,
        user_id: 'usr_qa_tl1_rsv',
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
        id: 'comp_floor_c2_scl',
        career_id: sclCareerId,
        user_id: 'usr_qa_tl1_rsv',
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
          if (filterStr.includes(`career_id = "${sclCareerId}"`)) {
            list = list.filter((c) => c.career_id === sclCareerId)
          }
        }
        return JSON.parse(JSON.stringify(list)) as T[]
      }

      pb.collection('car_components').update = async <T = CarComponentRecord>(
        id: string,
        data: any,
      ) => {
        const existing = compStore.get(id)
        if (!existing) throw new Error(`Componente ${id} não encontrado para update`)
        const updated: CarComponentRecord = {
          ...existing,
          ...data,
          updated: new Date().toISOString(),
        }
        compStore.set(id, updated)
        return JSON.parse(JSON.stringify(updated)) as T
      }

      pb.collection('career_receipts').create = async <T = CareerReceiptRecord>(data: any) => {
        const id = `rcpt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
        const record: CareerReceiptRecord = {
          ...data,
          id,
          created: new Date().toISOString(),
        }
        receiptStore.set(data.idempotency_key, record)
        return JSON.parse(JSON.stringify(record)) as T
      }

      pb.collection('career_receipts').getFullList = async <T = CareerReceiptRecord>(
        options?: any,
      ) => {
        let list = Array.from(receiptStore.values())
        if (options?.filter) {
          const filterStr: string = options.filter
          const match = filterStr.match(/idempotency_key = "([^"]+)"/)
          if (match) {
            list = list.filter((r) => r.idempotency_key === match[1])
          }
        }
        return JSON.parse(JSON.stringify(list)) as T[]
      }

      const sclEvent = buildMockEvent(sclCareerId)
      pb.collection('season_events').getOne = async <T = SeasonEventRecord>(id: string) => {
        return JSON.parse(JSON.stringify(sclEvent)) as T
      }
      pb.collection('season_events').update = async <T = SeasonEventRecord>(
        id: string,
        data: any,
      ) => {
        if (data.results) sclEvent.results = data.results
        return JSON.parse(JSON.stringify(sclEvent)) as T
      }

      // 1 & 2. Monta o estado inicial e escalação do reserva no Carro 1
      let sclState = weekendStateService.getWeekendState(sclEvent, career)
      sclState = weekendStateService.setTl1ReserveDriverAssignment(
        sclState,
        career,
        {
          selected: true,
          assignedCar: 1,
          reserveDriverId: driverR,
          replacedDriverId: driverA,
        },
        careerState,
      )

      // Garante sessão TL1
      const ensureRes = weekendStateService.ensurePracticeSession(sclEvent, career, 'TL1', sclState)
      sclState = ensureRes.state

      // Registra stints no TL1:
      // Carro 1 com 8 voltas físicas (40 km em circuito de 5km)
      // Carro 2 com 10 voltas físicas (50 km em circuito de 5km)
      const tl1Session = sclState.freePracticeData.TL1!
      tl1Session.stintsHistory = {
        car1: [
          {
            stintNumber: 1,
            driverId: driverR,
            driverName: 'Piloto Reserva',
            tyreSetId: 'tyre_set_c1_1',
            compound: 'SOFT',
            completedLaps: 8,
            targetLaps: 8,
            laps: Array.from({ length: 8 }, (_, i) => ({
              lapNumber: i + 1,
              lapTimeS: 82.5,
              tyreWearPct: 5,
              isValid: true,
            })),
            isReserveDriver: true,
          } as never,
        ],
        car2: [
          {
            stintNumber: 1,
            driverId: driverB,
            driverName: 'Piloto Titular B',
            tyreSetId: 'tyre_set_c2_1',
            compound: 'MEDIUM',
            completedLaps: 10,
            targetLaps: 10,
            laps: Array.from({ length: 10 }, (_, i) => ({
              lapNumber: i + 1,
              lapTimeS: 83.0,
              tyreWearPct: 4,
              isValid: true,
            })),
            isReserveDriver: false,
          } as never,
        ],
      }
      tl1Session.sessionMileageKm = { car1: 40, car2: 50 }

      // Validação 1: Carro 1 usa DRIVER_R como piloto efetivo em TL1
      const eff1_tl1 = weekendStateService.resolveEffectiveCockpitDriver(
        sclState,
        'TL1',
        1,
        driverA,
      )
      const check1Ok = eff1_tl1.effectiveDriverId === driverR && eff1_tl1.isReserve === true

      // Validação 2: Carro 2 usa DRIVER_B
      const eff2_tl1 = weekendStateService.resolveEffectiveCockpitDriver(
        sclState,
        'TL1',
        2,
        driverB,
      )
      const check2Ok = eff2_tl1.effectiveDriverId === driverB && eff2_tl1.isReserve === false

      // Executar completePracticeSession para TL1
      sclState = await weekendStateService.completePracticeSession(
        sclEvent,
        career,
        'TL1',
        sclState,
      )

      // Validação 3: PU do Carro 1 recebe km da sessão (40 km)
      const c1EngineAfter = compStore.get(compEngineC1.id)!
      const c2EngineAfter = compStore.get(compEngineC2.id)!
      const c1FloorAfter = compStore.get(compFloorC1.id)!
      const check3Ok = c1EngineAfter.mileage_km === 40 && c1EngineAfter.condition_pct < 100

      // Validação 4: Recibo ENGINE_USAGE_RECORDED do Carro 1 registra driver_id / payload / chave
      // Idempotency key esperada para Carro 1: ENGINE_USAGE_{career.id}_{event.id}_TL1_{driverR}
      const expectedEngineIdempC1 = `ENGINE_USAGE_${sclCareerId}_${sclEvent.id}_TL1_${driverR}`
      const receiptEngineC1 = receiptStore.get(expectedEngineIdempC1)
      const check4Ok =
        receiptEngineC1 !== undefined &&
        receiptEngineC1.action_type === 'ENGINE_USAGE_RECORDED' &&
        receiptEngineC1.idempotency_key === expectedEngineIdempC1

      // Validação 5: AERO_USAGE_RECORDED do Carro 1 quando aplicável
      // Idempotency key esperada: AERO_USAGE_{career.id}_{event.id}_TL1_{driverR}_{compFloorC1.id}
      const expectedAeroIdempC1 = `AERO_USAGE_${sclCareerId}_${sclEvent.id}_TL1_${driverR}_${compFloorC1.id}`
      const receiptAeroC1 = receiptStore.get(expectedAeroIdempC1)
      const check5Ok =
        receiptAeroC1 !== undefined &&
        receiptAeroC1.action_type === 'AERO_USAGE_RECORDED' &&
        receiptAeroC1.idempotency_key === expectedAeroIdempC1 &&
        c1FloorAfter.mileage_km === 40 &&
        c1FloorAfter.condition_pct < 100

      // Validação 6: DRIVER_A não recebe evento pós-sessão daquela participação
      const receiptsForDriverA = Array.from(receiptStore.values()).filter(
        (r) =>
          r.idempotency_key.includes(`_TL1_${driverA}`) ||
          r.idempotency_key.includes(`_TL1_${driverA}_`),
      )
      const check6Ok = receiptsForDriverA.length === 0

      // Validação 7: Carro 2 permanece associado a DRIVER_B
      const expectedEngineIdempC2 = `ENGINE_USAGE_${sclCareerId}_${sclEvent.id}_TL1_${driverB}`
      const receiptEngineC2 = receiptStore.get(expectedEngineIdempC2)
      const expectedAeroIdempC2 = `AERO_USAGE_${sclCareerId}_${sclEvent.id}_TL1_${driverB}_${compFloorC2.id}`
      const receiptAeroC2 = receiptStore.get(expectedAeroIdempC2)
      const check7Ok =
        c2EngineAfter.mileage_km === 50 &&
        receiptEngineC2 !== undefined &&
        receiptAeroC2 !== undefined

      // Validação 8: Chave idempotente do Carro 1 usa a identidade efetiva (contém DRIVER_R)
      const check8Ok =
        expectedEngineIdempC1.includes(driverR) &&
        !expectedEngineIdempC1.includes(driverA) &&
        expectedAeroIdempC1.includes(driverR) &&
        !expectedAeroIdempC1.includes(driverA)

      // Validação 9: Reprocessar completePracticeSession não duplica km, desgaste, eventos ENGINE nem eventos AERO
      const countReceiptsBeforeReplay = receiptStore.size
      const c1EngineKmBeforeReplay = c1EngineAfter.mileage_km
      const c1EngineCondBeforeReplay = c1EngineAfter.condition_pct
      const c1EngineUsageEventsBeforeReplay = c1EngineAfter.usage_history?.length || 0
      const c1FloorKmBeforeReplay = c1FloorAfter.mileage_km
      const c1FloorCondBeforeReplay = c1FloorAfter.condition_pct
      const c1FloorUsageEventsBeforeReplay = c1FloorAfter.usage_history?.length || 0

      // Segunda chamada (reprocessamento da sessão TL1)
      await weekendStateService.completePracticeSession(sclEvent, career, 'TL1', sclState)

      const c1EngineAfterReplay = compStore.get(compEngineC1.id)!
      const c1FloorAfterReplay = compStore.get(compFloorC1.id)!

      const check9Ok =
        receiptStore.size === countReceiptsBeforeReplay &&
        c1EngineAfterReplay.mileage_km === c1EngineKmBeforeReplay &&
        c1EngineAfterReplay.condition_pct === c1EngineCondBeforeReplay &&
        (c1EngineAfterReplay.usage_history?.length || 0) === c1EngineUsageEventsBeforeReplay &&
        c1FloorAfterReplay.mileage_km === c1FloorKmBeforeReplay &&
        c1FloorAfterReplay.condition_pct === c1FloorCondBeforeReplay &&
        (c1FloorAfterReplay.usage_history?.length || 0) === c1FloorUsageEventsBeforeReplay

      // Validação 10: Sessão seguinte sem substituição volta a usar DRIVER_A
      const eff1_tl2 = weekendStateService.resolveEffectiveCockpitDriver(
        sclState,
        'TL2',
        1,
        driverA,
      )
      const eff1_q1 = weekendStateService.resolveEffectiveCockpitDriver(sclState, 'Q1', 1, driverA)
      const eff1_race = weekendStateService.resolveEffectiveCockpitDriver(
        sclState,
        'Corrida',
        1,
        driverA,
      )
      const check10Ok =
        eff1_tl2.effectiveDriverId === driverA &&
        eff1_tl2.isReserve === false &&
        eff1_q1.effectiveDriverId === driverA &&
        eff1_q1.isReserve === false &&
        eff1_race.effectiveDriverId === driverA &&
        eff1_race.isReserve === false

      const sclAllOk =
        check1Ok &&
        check2Ok &&
        check3Ok &&
        check4Ok &&
        check5Ok &&
        check6Ok &&
        check7Ok &&
        check8Ok &&
        check9Ok &&
        check10Ok

      registerScenario(
        'SC-L',
        'Piloto efetivo nos efeitos pós-TL1 (completePracticeSession)',
        sclAllOk,
        sclAllOk
          ? `Piloto efetivo (${driverR}) validado com sucesso nos efeitos pós-TL1: C1 usou DRIVER_R, C2 usou DRIVER_B, PU do C1 recebeu 40 km, recibos ENGINE e AERO gerados com driver_id=${driverR}, titular DRIVER_A sem eventos indevidos, chaves de idempotência utilizam driver efetivo, reprocessamento não duplicou desgaste/recibos e sessões subsequentes (TL2/Q1/Corrida) voltaram automaticamente para DRIVER_A.`
          : `Falha na validação do cenário SC-L: c1=${check1Ok}, c2=${check2Ok}, c3=${check3Ok}, c4=${check4Ok}, c5=${check5Ok}, c6=${check6Ok}, c7=${check7Ok}, c8=${check8Ok}, c9=${check9Ok}, c10=${check10Ok}`,
        {
          check1_c1EffReserve: check1Ok,
          check2_c2EffTitular: check2Ok,
          check3_c1EngineKm: check3Ok,
          check4_engineReceiptEffDriver: check4Ok,
          check5_aeroReceiptEffDriver: check5Ok,
          check6_titularHasNoEvents: check6Ok,
          check7_c2RemainsTitular: check7Ok,
          check8_idempotencyKeysUseReserve: check8Ok,
          check9_reprocessIsIdempotent: check9Ok,
          check10_subsequentSessionsRestoreTitular: check10Ok,
        },
      )
    } finally {
      // Restaura mocks
      pb.collection('car_components').getOne = origGetOne
      pb.collection('car_components').getFullList = origGetFullList
      pb.collection('car_components').update = origUpdate
      pb.collection('career_receipts').create = origCreateReceipt
      pb.collection('career_receipts').getFullList = origGetFullListReceipts
      pb.collection('season_events').getOne = origGetOneEvent
      pb.collection('season_events').update = origUpdateEvent
      ;(pb.authStore as any).record = origAuthStoreRecord
    }
  }

  const passed = checksPassed === totalChecks

  return {
    suiteName: 'RESERVE-TL1-01B1 — ATRIBUTOS DO PILOTO RESERVA NO TL1',
    version: '0.0.160',
    timestamp: new Date().toISOString(),
    passed,
    checksPassed,
    totalChecks,
    scenarios,
    universeSummary: universeResults,
    stintCalculations: {
      titularBestLapS: titularLap,
      reserveBestLapS: reserveLap,
      deltaBestLapS: measuredDelta,
      reserveAuthorName: resAuthor,
      reserveDriverId,
      titularDriverId: d1Id,
      isReserveSnapshot: snapshotOk,
      tl2TitularRestored: tl2Restored,
    },
  }
}
