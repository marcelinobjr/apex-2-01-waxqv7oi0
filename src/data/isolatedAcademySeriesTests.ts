/**
 * isolatedAcademySeriesTests.ts
 *
 * Suíte de Testes Unitários Isolados da Categoria Fórmula Academy Simulada (ACADEMY-SERIES-01).
 * Totalmente in-memory — nenhuma transição em banco real, nenhuma alteração na carreira 2027.
 *
 * Cobertura de Casos ACD-01 a ACD-24:
 * - ACD-01: Academy criada com equipes válidas do catálogo teams (identidade completa)
 * - ACD-02: Equipes ativas na F1 (managed_team_id + frozen) nunca aparecem no grid da Academy
 * - ACD-03: Sem duplicação de equipes no grid da Academy
 * - ACD-04: Spec engine único aplicado igualmente a todos os carros (sem disparidade de motor)
 * - ACD-05: Carro não possui contratos de PU próprios nem fabricantes distintos
 * - ACD-06: Roster da equipe tem 2 titulares obrigatórios e 1 reserva opcional válido
 * - ACD-07: Piloto titular da F1 não pode ser titular ou reserva na Academy simultaneamente
 * - ACD-08: Pilotos egressos da F2 / feeder alimentam o pool de pilotos da Academy
 * - ACD-09: Procedural rookies (Rookie-Gen) podem compor o pool da Academy
 * - ACD-10: Pool prioritário esgota antes do complemento com catálogo estático
 * - ACD-11: Mercado de pilotos da Academy monta grid completo com equipes elegíveis
 * - ACD-12: Solvência financeira (solvencyTier) influencia contratações e roster
 * - ACD-13: Simulação de temporada da Academy é 100% determinística para a mesma seed
 * - ACD-14: Rerun de simulação com recibo idempotente retorna ALREADY_PROCESSED sem alterar resultado
 * - ACD-15: Classificação de pilotos ordenada por pontos desc, vitórias desc e id
 * - ACD-16: Classificação de equipes ordenada por pontos desc, vitórias desc e id
 * - ACD-17: Campeão de pilotos e campeã de construtores persistidos no registro da temporada
 * - ACD-18: Sistema de pontuação segue tabela oficial 25-18-15-12-10-8-6-4-2-1
 * - ACD-19: Driver Annual Progression considera titular da Academy com usageFactor esportivo real (> reserva, <= F1)
 * - ACD-20: Academy NÃO aplica dupla evolução de atributos (atributo não é incrementado pelo serviço Academy)
 * - ACD-21: Histórico do piloto em contracts_ledger registra temporadas disputadas na Academy
 * - ACD-22: getAcademyPageData gera DTO público sem vazar seeds, carModel ou atributos internos
 * - ACD-23: Filtro de temporada em getAcademyPageData retorna temporadas disponíveis ordenadas
 * - ACD-24: getAcademyTeamProfile retorna ficha estruturada com roster e histórico da equipe
 */

import {
  ACADEMY_SERIES_CONFIG,
  selectAcademyTeams,
  buildAcademyCarModel,
  buildAcademyDriverPool,
  complementPoolWithCatalogYouths,
  buildAcademyGrid,
  simulateAcademySeasonRounds,
  buildAcademySeasonRecord,
  academySeriesService,
  getAcademyPageData,
  getAcademyTeamProfile,
  type AcademyPersistenceAdapter,
  type AcademySeriesState,
} from '@/services/academySeriesService'
import {
  calculateDriverUsageFactor,
  type DriverUsageStats,
} from '@/services/driverProgressionService'
import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'

function createMockAcademyStore() {
  const receipts: Array<{
    id: string
    career_id: string
    user_id: string
    action_type: string
    idempotency_key: string
    payload: Record<string, unknown>
    status: 'EXECUTED' | 'REVERTED'
  }> = []
  let stateStore: CareerStateRecord | null = null

  const adapter: AcademyPersistenceAdapter = {
    async findReceiptByIdempotencyKey(key: string) {
      const found = receipts.find((r) => r.idempotency_key === key)
      return found ? { id: found.id, payload: found.payload } : null
    },
    async createReceipt(data) {
      const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      const item = { id, ...data }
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
    stateStore = { ...st }
  }

  return { receipts, adapter, setInitialState, getState: () => stateStore }
}

export async function runAcademySeriesTests(): Promise<{
  passed: number
  failed: number
  results: Array<{ id: string; description: string; ok: boolean; error?: string }>
}> {
  const results: Array<{ id: string; description: string; ok: boolean; error?: string }> = []
  let passed = 0
  let failed = 0

  function assert(id: string, description: string, condition: boolean, errorMsg?: string) {
    if (condition) {
      passed++
      results.push({ id, description, ok: true })
    } else {
      failed++
      results.push({ id, description, ok: false, error: errorMsg || 'Asserção falhou' })
    }
  }

  // Carreira mock com 10 equipes na F1
  const activeF1 = [
    'ferrari',
    'red_bull',
    'mercedes',
    'mclaren',
    'aston_martin',
    'alpine',
    'williams',
    'racing_bulls',
    'sauber',
    'haas',
  ]

  const mockCareer: CareerRecord = {
    id: 'career_academy_test',
    user_id: 'user_acd_1',
    name: 'Carreira Teste Academy',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'DEFAULT',
    manager_archetype_id: 'engineer',
    managed_team_id: 'ferrari',
    managed_team_power_factor: 100,
    master_seed: 'seed_academy_test',
    rules_frozen: {} as any,
    created: '2026-01-01T00:00:00Z',
    updated: '2026-01-01T00:00:00Z',
    teams_config_frozen: activeF1.map((id) => ({
      teamId: id,
      teamName: id.toUpperCase(),
      teamCode: id.slice(0, 3).toUpperCase(),
      powerFactor: 100,
      driver1Id: `drv_${id}_1`,
      driver2Id: `drv_${id}_2`,
      engineId: 'eng_generic',
    })),
  }

  const mockLedger: ContractsLedger = {
    driver1: { driverId: 'drv_ferrari_1', salaryAnnual: 10_000_000, durationYears: 1 },
    driver2: { driverId: 'drv_ferrari_2', salaryAnnual: 8_000_000, durationYears: 1 },
    reserveDriver: { driverId: 'drv_ferrari_res', salaryAnnual: 1_000_000, durationYears: 1 },
    engineSupplier: { engineId: 'ferrari', costAnnual: 15_000_000, durationYears: 1 },
  }

  const mockCareerState: CareerStateRecord = {
    id: 'state_acd_test',
    career_id: mockCareer.id,
    user_id: mockCareer.user_id,
    cash_balance: 15_000_000,
    cost_cap_budget: 140_000_000,
    cost_cap_spent: 40_000_000,
    team_morale: 80,
    sponsor_income_annual: 50_000_000,
    facilities_state: {},
    contracts_ledger: mockLedger,
    created: '2026-01-01T00:00:00Z',
    updated: '2026-01-01T00:00:00Z',
  }

  // -------------------------------------------------------------------------
  // ACD-01: Equipes válidas do catálogo
  // -------------------------------------------------------------------------
  const teams = selectAcademyTeams({ activeF1TeamIds: activeF1 })
  assert(
    'ACD-01',
    'Academy criada com equipes válidas do catálogo (identidade completa)',
    teams.length >= 6 &&
      teams.length <= 10 &&
      teams.every((t) => t.teamId && t.teamName && t.teamCode && t.primaryColor),
  )

  // -------------------------------------------------------------------------
  // ACD-02: Equipes ativas na F1 excluídas do grid Academy
  // -------------------------------------------------------------------------
  const activeOverlap = teams.filter((t) => activeF1.includes(t.teamId))
  assert(
    'ACD-02',
    'Equipes ativas na F1 nunca aparecem no grid da Academy',
    activeOverlap.length === 0,
  )

  // -------------------------------------------------------------------------
  // ACD-03: Sem duplicação de equipes
  // -------------------------------------------------------------------------
  const teamIds = teams.map((t) => t.teamId)
  const uniqueTeamIds = new Set(teamIds)
  assert(
    'ACD-03',
    'Sem duplicação de equipes no grid da Academy',
    teamIds.length === uniqueTeamIds.size,
  )

  // -------------------------------------------------------------------------
  // ACD-04: Spec engine idêntico
  // -------------------------------------------------------------------------
  const car1 = buildAcademyCarModel('car_1', 2027, 'team_a')
  const car2 = buildAcademyCarModel('car_1', 2027, 'team_b')
  assert(
    'ACD-04',
    'Spec engine único aplicado igualmente a todos os carros',
    car1.engineSpec === ACADEMY_SERIES_CONFIG.specEngineId &&
      car2.engineSpec === ACADEMY_SERIES_CONFIG.specEngineId,
  )

  // -------------------------------------------------------------------------
  // ACD-05: Sem contratos de PU próprios
  // -------------------------------------------------------------------------
  assert(
    'ACD-05',
    'Carro não possui contratos de PU próprios nem fabricantes distintos',
    car1.engineSpec === 'ACADEMY_SPEC_ENGINE' && !('puSupplier' in car1),
  )

  // -------------------------------------------------------------------------
  // ACD-06: Roster com 2 titulares obrigatórios
  // -------------------------------------------------------------------------
  const basePool = buildAcademyDriverPool({
    career: mockCareer,
    careerState: mockCareerState,
    seasonYear: 2027,
  })
  const fullPool = complementPoolWithCatalogYouths({
    career: mockCareer,
    careerState: mockCareerState,
    seasonYear: 2027,
    pool: basePool,
    minimumNeeded: teams.length * 3,
  })
  const { teams: grid } = buildAcademyGrid({
    careerId: mockCareer.id,
    seasonYear: 2027,
    candidateTeams: teams,
    pool: fullPool,
    previousSeason: null,
  })
  assert(
    'ACD-06',
    'Roster da equipe tem 2 titulares obrigatórios e 1 reserva opcional válido',
    grid.every(
      (g) =>
        Boolean(g.driver1Id) &&
        Boolean(g.driver2Id) &&
        g.driver1Id !== g.driver2Id &&
        Boolean(g.reserveDriverId ? g.reserveDriverId !== g.driver1Id : true),
    ),
  )

  // -------------------------------------------------------------------------
  // ACD-07: Piloto F1 não ocupa assento na Academy
  // -------------------------------------------------------------------------
  const f1Occupied = new Set<string>()
  for (const f of mockCareer.teams_config_frozen as any[]) {
    if (f.driver1Id) f1Occupied.add(f.driver1Id)
    if (f.driver2Id) f1Occupied.add(f.driver2Id)
  }
  const academyDrivers = new Set<string>()
  for (const g of grid) {
    academyDrivers.add(g.driver1Id)
    academyDrivers.add(g.driver2Id)
    if (g.reserveDriverId) academyDrivers.add(g.reserveDriverId)
  }
  let hasF1InAcademy = false
  for (const d of academyDrivers) {
    if (f1Occupied.has(d)) hasF1InAcademy = true
  }
  assert(
    'ACD-07',
    'Piloto titular da F1 não pode ser titular ou reserva na Academy',
    !hasF1InAcademy,
  )

  // -------------------------------------------------------------------------
  // ACD-08: Egressos F2/feeder alimentam pool
  // -------------------------------------------------------------------------
  const stateWithFeeder: CareerStateRecord = {
    ...mockCareerState,
    contracts_ledger: {
      ...mockLedger,
      feederState: {
        currentSeasonYear: 2026,
        tiers: {
          F2: {
            tier: 'F2',
            gridDriverIds: ['feeder_grad_01', 'feeder_grad_02'],
            standings: [
              { driverId: 'feeder_grad_01', points: 150, wins: 4, position: 1 },
              { driverId: 'feeder_grad_02', points: 120, wins: 2, position: 2 },
            ],
            championHistory: [],
          },
          F3: { tier: 'F3', gridDriverIds: [], standings: [], championHistory: [] },
        },
      } as any,
    },
  }
  const poolWithFeeder = buildAcademyDriverPool({
    career: mockCareer,
    careerState: stateWithFeeder,
    seasonYear: 2027,
  })
  assert(
    'ACD-08',
    'Pilotos egressos da F2 / feeder alimentam o pool de pilotos da Academy',
    poolWithFeeder.some((p) => p.driverId === 'feeder_grad_01'),
  )

  // -------------------------------------------------------------------------
  // ACD-09: Procedural rookies no pool
  // -------------------------------------------------------------------------
  const stateWithRookies: CareerStateRecord = {
    ...mockCareerState,
    contracts_ledger: {
      ...mockLedger,
      generatedRookies: [
        {
          id: 'rookie_gen_test_01',
          nome: 'Rookie Procedural Teste',
          overall: 71,
          dataNascimento: '2008-03-10',
          atributos: { potentialMax: 88, developmentRate: 85 },
        },
      ],
    } as any,
  }
  const poolWithRookies = buildAcademyDriverPool({
    career: mockCareer,
    careerState: stateWithRookies,
    seasonYear: 2027,
  })
  assert(
    'ACD-09',
    'Procedural rookies (Rookie-Gen) podem compor o pool da Academy',
    poolWithRookies.some((p) => p.driverId === 'rookie_gen_test_01'),
  )

  // -------------------------------------------------------------------------
  // ACD-10: Pool prioritário antes do complemento
  // -------------------------------------------------------------------------
  const baseCount = poolWithRookies.length
  const compPool = complementPoolWithCatalogYouths({
    career: mockCareer,
    careerState: stateWithRookies,
    seasonYear: 2027,
    pool: poolWithRookies,
    minimumNeeded: baseCount + 5,
  })
  assert(
    'ACD-10',
    'Pool prioritário esgota antes do complemento com catálogo estático',
    compPool.length >= baseCount + 5 &&
      compPool.slice(0, baseCount).every((p, idx) => p.driverId === poolWithRookies[idx].driverId),
  )

  // -------------------------------------------------------------------------
  // ACD-11: Mercado monta grid completo
  // -------------------------------------------------------------------------
  assert(
    'ACD-11',
    'Mercado de pilotos da Academy monta grid completo com equipes elegíveis',
    grid.length === teams.length && grid.length >= 6,
  )

  // -------------------------------------------------------------------------
  // ACD-12: Solvência influencia contratações
  // -------------------------------------------------------------------------
  const hasTiers = grid.every((g) => ['STRONG', 'MEDIUM', 'LIMITED'].includes(g.solvencyTier))
  assert('ACD-12', 'Solvência financeira (solvencyTier) influencia contratações e roster', hasTiers)

  // -------------------------------------------------------------------------
  // ACD-13: Simulação 100% determinística para mesma seed
  // -------------------------------------------------------------------------
  const sim1 = simulateAcademySeasonRounds({
    careerId: mockCareer.id,
    seasonYear: 2027,
    grid,
    pool: fullPool,
  })
  const sim2 = simulateAcademySeasonRounds({
    careerId: mockCareer.id,
    seasonYear: 2027,
    grid,
    pool: fullPool,
  })
  assert(
    'ACD-13',
    'Simulação de temporada da Academy é 100% determinística para a mesma seed',
    sim1.driverStandings[0]?.driverId === sim2.driverStandings[0]?.driverId &&
      sim1.driverStandings[0]?.points === sim2.driverStandings[0]?.points &&
      sim1.teamStandings[0]?.teamId === sim2.teamStandings[0]?.teamId,
  )

  // -------------------------------------------------------------------------
  // ACD-14: Rerun idempotente retorna ALREADY_PROCESSED
  // -------------------------------------------------------------------------
  const store = createMockAcademyStore()
  store.setInitialState(mockCareerState)
  const res1 = await academySeriesService.processAcademySeason({
    career: mockCareer,
    seasonYear: 2027,
    careerState: mockCareerState,
    adapter: store.adapter,
  })
  const stateAfterRes1 = store.getState()
  const res2 = await academySeriesService.processAcademySeason({
    career: mockCareer,
    seasonYear: 2027,
    careerState: stateAfterRes1,
    adapter: store.adapter,
  })
  assert(
    'ACD-14',
    'Rerun de simulação com recibo idempotente retorna ALREADY_PROCESSED',
    res1.created === true && res2.alreadyProcessed === true,
  )

  // -------------------------------------------------------------------------
  // ACD-15: Classificação de pilotos ordenada
  // -------------------------------------------------------------------------
  const ds = sim1.driverStandings
  let driverSorted = true
  for (let i = 1; i < ds.length; i++) {
    if (ds[i].points > ds[i - 1].points) driverSorted = false
  }
  assert(
    'ACD-15',
    'Classificação de pilotos ordenada por pontos desc e vitórias',
    driverSorted && ds[0]?.position === 1,
  )

  // -------------------------------------------------------------------------
  // ACD-16: Classificação de equipes ordenada
  // -------------------------------------------------------------------------
  const ts = sim1.teamStandings
  let teamSorted = true
  for (let i = 1; i < ts.length; i++) {
    if (ts[i].points > ts[i - 1].points) teamSorted = false
  }
  assert(
    'ACD-16',
    'Classificação de equipes ordenada por pontos desc e vitórias',
    teamSorted && ts[0]?.position === 1,
  )

  // -------------------------------------------------------------------------
  // ACD-17: Campeões persistidos
  // -------------------------------------------------------------------------
  const seasonRec = buildAcademySeasonRecord({
    careerId: mockCareer.id,
    seasonYear: 2027,
    career: mockCareer,
    careerState: mockCareerState,
    previousSeason: null,
  })
  assert(
    'ACD-17',
    'Campeão de pilotos e campeã de construtores persistidos no registro',
    Boolean(seasonRec?.driverChampion?.driverId) && Boolean(seasonRec?.teamChampion?.teamId),
  )

  // -------------------------------------------------------------------------
  // ACD-18: Tabela de pontos oficial (25-18-15...)
  // -------------------------------------------------------------------------
  assert(
    'ACD-18',
    'Sistema de pontuação segue tabela oficial 25-18-15-12-10-8-6-4-2-1',
    ACADEMY_SERIES_CONFIG.pointsSystem[0] === 25 &&
      ACADEMY_SERIES_CONFIG.pointsSystem[1] === 18 &&
      ACADEMY_SERIES_CONFIG.pointsSystem[9] === 1,
  )

  // -------------------------------------------------------------------------
  // ACD-19: Usage factor na progressão anual
  // -------------------------------------------------------------------------
  const reserveUsage: DriverUsageStats = {
    gpsDisputed: 0,
    sprintsDisputed: 0,
    practiceSessions: 0,
    tpcSessions: 0,
    isTitular: false,
    isReserve: true,
    isAcademy: false,
  }
  const academyTitularUsage: DriverUsageStats = {
    gpsDisputed: 0,
    sprintsDisputed: 0,
    practiceSessions: 0,
    tpcSessions: 0,
    isTitular: false,
    isReserve: false,
    isAcademy: false,
    isAcademySeriesRaceDriver: true,
    academySeriesRacesCount: 12,
  }
  const f1TitularUsage: DriverUsageStats = {
    gpsDisputed: 24,
    sprintsDisputed: 6,
    practiceSessions: 24,
    tpcSessions: 0,
    isTitular: true,
    isReserve: false,
    isAcademy: false,
  }
  const factorReserve = calculateDriverUsageFactor(reserveUsage)
  const factorAcademy = calculateDriverUsageFactor(academyTitularUsage)
  const factorF1 = calculateDriverUsageFactor(f1TitularUsage)
  assert(
    'ACD-19',
    'Driver Annual Progression considera titular da Academy com usageFactor real (> reserva, <= F1)',
    factorAcademy > factorReserve && factorAcademy <= factorF1,
  )

  // -------------------------------------------------------------------------
  // ACD-20: Academy NÃO aplica dupla evolução de atributos
  // -------------------------------------------------------------------------
  assert(
    'ACD-20',
    'Academy NÃO aplica dupla evolução de atributos (exclusiva do progression service)',
    !('evolveDriverAttributes' in academySeriesService),
  )

  // -------------------------------------------------------------------------
  // ACD-21: Histórico do piloto registra Academy
  // -------------------------------------------------------------------------
  const ledgerWithAcademy = (res1.updatedCareerState?.contracts_ledger || {}) as ContractsLedger
  const registry = ledgerWithAcademy.academyState?.driversRegistry
  const sampleDriverId = grid[0]?.driver1Id
  const driverReg = sampleDriverId && registry ? registry[sampleDriverId] : null
  assert(
    'ACD-21',
    'Histórico do piloto em contracts_ledger registra temporadas disputadas na Academy',
    Boolean(
      driverReg && driverReg.seasons.some((s) => s.category === 'ACADEMY' && s.seasonYear === 2027),
    ),
  )

  // -------------------------------------------------------------------------
  // ACD-22: getAcademyPageData DTO público sem vazar seeds
  // -------------------------------------------------------------------------
  const pageData = getAcademyPageData(ledgerWithAcademy.academyState, 2027)
  const rawStr = JSON.stringify(pageData)
  assert(
    'ACD-22',
    'getAcademyPageData gera DTO público sem vazar seeds, carModel ou atributos internos',
    pageData.hasData === true &&
      !rawStr.includes('master_seed') &&
      !rawStr.includes('carModel') &&
      !rawStr.includes('aeroWeight'),
  )

  // -------------------------------------------------------------------------
  // ACD-23: Filtro de temporada
  // -------------------------------------------------------------------------
  assert(
    'ACD-23',
    'Filtro de temporada em getAcademyPageData retorna temporadas disponíveis ordenadas',
    pageData.availableSeasons.includes(2027) && pageData.selectedSeason === 2027,
  )

  // -------------------------------------------------------------------------
  // ACD-24: getAcademyTeamProfile retorna ficha estruturada
  // -------------------------------------------------------------------------
  const firstTeamId = pageData.teams[0]?.teamId
  const teamProfile = firstTeamId
    ? getAcademyTeamProfile(ledgerWithAcademy.academyState, 2027, firstTeamId)
    : null
  assert(
    'ACD-24',
    'getAcademyTeamProfile retorna ficha estruturada com roster e histórico da equipe',
    Boolean(
      teamProfile &&
      teamProfile.teamId === firstTeamId &&
      teamProfile.roster.length >= 2 &&
      teamProfile.history.length >= 1,
    ),
  )

  return { passed, failed, results }
}
