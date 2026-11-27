/**
 * isolatedAcademyDynamicGridTests.ts
 *
 * APEX-ROSTER-2028-01 — TESTE A: homologação da F1 Academy DINÂMICA (ADG-01 a ADG-17).
 * Execução REAL das funções (selectAcademyTeams, buildAcademyDriverPool,
 * complementPoolWithCatalogYouths, buildAcademyGrid, ensureAcademySeasonInitialized)
 * sobre cenários isolados em memória — NUNCA contra a carreira real do usuário.
 *
 * Cenários:
 * - Principal: catálogo 33 equipes, 11 na F1 → Academy 22 equipes / 44 titulares /
 *   22 reservas; F1 22 titulares + 11 reservas (fixture) = 99 postos esportivos.
 * - Dinamismo: 10 equipes F1 → 23 na Academy; 12 equipes F1 → 21 na Academy.
 * - Temporal: (a) carreira nova com Academy completa desde a 1ª temporada;
 *   (b) carreira existente: temporada 2027 legado preservada byte a byte,
 *   ampliação somente na formação de 2028.
 * - Integridade: sem equipe em F1 e Academy simultaneamente; nenhuma equipe do
 *   catálogo de fora; recrutamento de novatos determinístico, sem duplicar
 *   identidades e sem retrato genérico virando piloto preexistente; reprocesso
 *   idempotente (não duplica pilotos/contratos).
 */

import {
  ACADEMY_SERIES_CONFIG,
  selectAcademyTeams,
  buildAcademyDriverPool,
  complementPoolWithCatalogYouths,
  buildAcademyGrid,
  academySeriesService,
  type AcademyPersistenceAdapter,
  type AcademySeasonRecord,
  type AcademySeriesState,
} from '@/services/academySeriesService'
import { teams, drivers } from '@/data/game'
import { getRegisteredProceduralDriver } from '@/services/rookieRegistry'
import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'

export interface AdgTestResult {
  id: string
  description: string
  ok: boolean
  details: string
}

// ---------------------------------------------------------------------------
// Fixtures isoladas (IDs inventados; nenhum dado da carreira real)
// ---------------------------------------------------------------------------

const CATALOG_IDS = teams.map((t) => t.id).sort((a, b) => a.localeCompare(b))

function buildScenario(f1TeamCount: number) {
  const f1TeamIds = CATALOG_IDS.slice(0, f1TeamCount)
  const managedTeamId = f1TeamIds[0]

  const teamsConfigFrozen = f1TeamIds.map((teamId, idx) => ({
    teamId,
    teamName: `Equipe F1 ${idx + 1}`,
    teamCode: `F${String(idx + 1).padStart(2, '0')}`,
    powerFactor: 100,
    driver1Id: `pil_${String(idx * 2 + 1).padStart(4, '0')}`,
    driver2Id: `pil_${String(idx * 2 + 2).padStart(4, '0')}`,
    engineId: 'ENG-0001',
  }))
  // Reservas da F1 são constructo de carreira (1 por equipe) — fixture do cenário.
  const f1ReserveIds = f1TeamIds.map((teamId, idx) => `res_f1_${teamId}_${idx}`)

  const career: CareerRecord = {
    id: `career_adg_${f1TeamCount}`,
    user_id: 'user_adg_test',
    name: 'Carreira Teste A (isolada)',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'DEFAULT',
    manager_archetype_id: 'engineer',
    managed_team_id: managedTeamId,
    managed_team_power_factor: 100,
    master_seed: 'seed_adg_test',
    rules_frozen: {} as any,
    created: '2026-01-01T00:00:00Z',
    updated: '2026-01-01T00:00:00Z',
    teams_config_frozen: teamsConfigFrozen as any,
  }

  const ledger: ContractsLedger = {
    driver1: {
      driverId: teamsConfigFrozen[0].driver1Id,
      salaryAnnual: 10_000_000,
      durationYears: 2,
    },
    driver2: {
      driverId: teamsConfigFrozen[0].driver2Id,
      salaryAnnual: 8_000_000,
      durationYears: 2,
    },
    reserveDriver: {
      driverId: f1ReserveIds[0],
      salaryAnnual: 1_000_000,
      durationYears: 1,
    },
    engineSupplier: { engineId: 'ENG-0001', costAnnual: 15_000_000, durationYears: 2 },
  } as ContractsLedger

  const careerState: CareerStateRecord = {
    id: `state_adg_${f1TeamCount}`,
    career_id: career.id,
    user_id: career.user_id,
    cash_balance: 15_000_000,
    cost_cap_budget: 140_000_000,
    cost_cap_spent: 40_000_000,
    team_morale: 80,
    sponsor_income_annual: 50_000_000,
    facilities_state: {},
    contracts_ledger: ledger,
    created: '2026-01-01T00:00:00Z',
    updated: '2026-01-01T00:00:00Z',
  }

  const f1Occupied = new Set<string>()
  for (const t of teamsConfigFrozen) {
    f1Occupied.add(t.driver1Id)
    f1Occupied.add(t.driver2Id)
  }
  for (const r of f1ReserveIds) f1Occupied.add(r)

  return { f1TeamIds, f1ReserveIds, career, careerState, f1Occupied, managedTeamId }
}

function createMockStore() {
  const receipts: Array<Record<string, unknown>> = []
  let stateStore: CareerStateRecord | null = null
  const adapter: AcademyPersistenceAdapter = {
    async findReceiptByIdempotencyKey(key: string) {
      const found = receipts.find((r) => r.idempotency_key === key)
      return found ? { id: String(found.id), payload: found.payload as any } : null
    },
    async createReceipt(data) {
      const item = { id: `rec_${receipts.length + 1}`, ...data } as any
      receipts.push(item)
      return item
    },
    async updateCareerState(_id, changes) {
      if (stateStore) stateStore = { ...stateStore, ...changes }
      return stateStore!
    },
    async getCareerState(_id) {
      return stateStore
    },
  }
  return {
    receipts,
    adapter,
    setInitialState(st: CareerStateRecord) {
      stateStore = { ...st }
    },
    getState: () => stateStore,
  }
}

function countGridPosts(
  gridTeams: Array<{ driver1Id: string; driver2Id: string; reserveDriverId?: string }>,
) {
  let titulares = 0
  let reservas = 0
  const driverIds = new Set<string>()
  let semReserva = 0
  for (const t of gridTeams) {
    if (t.driver1Id && t.driver2Id && t.driver1Id !== t.driver2Id) titulares += 2
    if (
      t.reserveDriverId &&
      t.reserveDriverId !== t.driver1Id &&
      t.reserveDriverId !== t.driver2Id
    ) {
      reservas += 1
    } else {
      semReserva += 1
    }
    driverIds.add(t.driver1Id)
    driverIds.add(t.driver2Id)
    if (t.reserveDriverId) driverIds.add(t.reserveDriverId)
  }
  return { titulares, reservas, driverIds, semReserva }
}

// ---------------------------------------------------------------------------
// Suíte
// ---------------------------------------------------------------------------

export async function runAcademyDynamicGridTests(): Promise<{
  passed: number
  failed: number
  results: AdgTestResult[]
}> {
  const results: AdgTestResult[] = []
  let passed = 0
  let failed = 0
  const check = (id: string, description: string, ok: boolean, details = '') => {
    if (ok) passed++
    else failed++
    results.push({ id, description, ok, details })
  }

  // -------------------------------------------------------------------------
  // ADG-01: Catálogo com 33 equipes (base do cenário principal)
  // -------------------------------------------------------------------------
  check(
    'ADG-01',
    'Catálogo base possui 33 equipes com identidade válida',
    CATALOG_IDS.length === 33 && teams.every((t) => t.nome && t.codigo && t.pais && t.corPrimaria),
    `catálogo=${CATALOG_IDS.length}`,
  )

  // -------------------------------------------------------------------------
  // CENÁRIO PRINCIPAL: 33 equipes, 11 na F1
  // -------------------------------------------------------------------------
  const main = buildScenario(11)
  const academyTeams = selectAcademyTeams({ activeF1TeamIds: main.f1TeamIds })

  check(
    'ADG-02',
    'Cenário principal: 11 equipes na F1 e 22 na F1 Academy',
    main.f1TeamIds.length === 11 && academyTeams.length === 22,
    `F1=${main.f1TeamIds.length} Academy=${academyTeams.length}`,
  )

  const academyIds = academyTeams.map((t) => t.teamId)
  const overlap = academyIds.filter((id) => main.f1TeamIds.includes(id))
  const missing = CATALOG_IDS.filter(
    (id) => !main.f1TeamIds.includes(id) && !academyIds.includes(id),
  )
  const duplicated = new Set(academyIds).size !== academyIds.length
  check(
    'ADG-03',
    'Nenhuma equipe em F1 e Academy simultaneamente; nenhuma equipe do catálogo de fora; sem duplicatas',
    overlap.length === 0 && missing.length === 0 && !duplicated,
    `overlap=${overlap.length} fora=${missing.length}`,
  )

  const academyAgain = selectAcademyTeams({ activeF1TeamIds: main.f1TeamIds })
  check(
    'ADG-04',
    'Seleção determinística: mesmos IDs na mesma ordem em chamada repetida (IDs estáveis)',
    JSON.stringify(academyAgain.map((t) => t.teamId)) === JSON.stringify(academyIds),
    `primeiros=${academyIds.slice(0, 3).join(',')}`,
  )

  // -------------------------------------------------------------------------
  // ADG-05..08: Elencos completos (Titular 1, Titular 2 e Reserva nas 22 equipes)
  // -------------------------------------------------------------------------
  const basePool = buildAcademyDriverPool({
    career: main.career,
    careerState: main.careerState,
    seasonYear: 2028,
  })
  const needed = academyTeams.length * 3
  const fullPool = complementPoolWithCatalogYouths({
    career: main.career,
    careerState: main.careerState,
    seasonYear: 2028,
    pool: basePool,
    minimumNeeded: needed,
  })
  const gridRes = buildAcademyGrid({
    careerId: main.career.id,
    seasonYear: 2028,
    candidateTeams: academyTeams,
    pool: fullPool,
    previousSeason: null,
  })
  const posts = countGridPosts(gridRes.teams)

  check(
    'ADG-05',
    'As 22 equipes da Academy têm Titular 1, Titular 2 e Reserva contratados e vinculados',
    gridRes.teams.length === 22 &&
      gridRes.teams.every(
        (g) => g.driver1Id && g.driver2Id && g.driver1Id !== g.driver2Id && g.reserveDriverId,
      ),
    `equipes=${gridRes.teams.length} titulares=${posts.titulares} reservas=${posts.reservas} semReserva=${posts.semReserva}`,
  )

  const f1InAcademy = Array.from(posts.driverIds).filter((d) => main.f1Occupied.has(d))
  check(
    'ADG-06',
    '44 titulares + 22 reservas = 66 pilotos únicos na Academy; nenhum deles ocupado pela F1',
    posts.titulares === 44 &&
      posts.reservas === 22 &&
      posts.driverIds.size === 66 &&
      f1InAcademy.length === 0,
    `unicos=${posts.driverIds.size} invasaoF1=${f1InAcademy.length}`,
  )

  const totalPosts = 22 + 11 + posts.titulares + posts.reservas
  check(
    'ADG-07',
    'Total de postos esportivos do cenário principal = 99 (22+11 F1 fixture, 44+22 Academy)',
    totalPosts === 99,
    `F1=22+11 Academy=${posts.titulares}+${posts.reservas} total=${totalPosts}`,
  )

  check(
    'ADG-08',
    'Nenhuma equipe da Academy fica sem reserva ao iniciar a temporada',
    posts.semReserva === 0,
    `semReserva=${posts.semReserva}`,
  )

  // -------------------------------------------------------------------------
  // ADG-09/10: Recrutamento de novatos (ROOKIE-GEN-01A determinístico)
  // -------------------------------------------------------------------------
  const gen1 = gridRes.generatedRookies
  const genIds1 = gen1.map((r) => r.id)
  const genUnique = new Set(genIds1).size === genIds1.length
  const gen2 = buildAcademyGrid({
    careerId: main.career.id,
    seasonYear: 2028,
    candidateTeams: academyTeams,
    pool: fullPool,
    previousSeason: null,
  }).generatedRookies
  const genIds2 = gen2.map((r) => r.id)
  const catalogDriverIds = new Set(drivers.map((d) => d.id))
  const collidesCatalog = genIds1.filter(
    (id) => catalogDriverIds.has(id) || main.f1Occupied.has(id),
  )
  check(
    'ADG-09',
    'Recrutamento gera novatos quando o pool não cobre as vagas; IDs únicos e determinísticos; sem colisão com catálogo/F1',
    gen1.length > 0 &&
      genUnique &&
      JSON.stringify(genIds1) === JSON.stringify(genIds2) &&
      collidesCatalog.length === 0,
    `gerados=${genIds1.length} unicos=${genUnique} deterministic=${JSON.stringify(genIds1) === JSON.stringify(genIds2)} colisoes=${collidesCatalog.length}`,
  )

  const registeredOk = gen1.every((r) => {
    const proc = getRegisteredProceduralDriver(r.id) as any
    return proc && proc.atributos
  })
  const notPreexisting = gen1.every(
    (r) => !catalogDriverIds.has(r.id) && !String(r.id).startsWith('pil_'),
  )
  check(
    'ADG-10',
    'Novatos são pilotos procedurais NOVOS registrados (nunca retrato genérico convertido em piloto preexistente)',
    registeredOk && notPreexisting,
    `registrados=${gen1.filter((r) => Boolean(getRegisteredProceduralDriver(r.id) as any)).length}/${gen1.length}`,
  )

  // -------------------------------------------------------------------------
  // ADG-11/12/13: Dinamismo do grid (10 e 12 equipes na F1)
  // -------------------------------------------------------------------------
  const runDyn = (f1Count: number) => {
    const sc = buildScenario(f1Count)
    const cand = selectAcademyTeams({ activeF1TeamIds: sc.f1TeamIds })
    const pool = complementPoolWithCatalogYouths({
      career: sc.career,
      careerState: sc.careerState,
      seasonYear: 2028,
      pool: buildAcademyDriverPool({
        career: sc.career,
        careerState: sc.careerState,
        seasonYear: 2028,
      }),
      minimumNeeded: cand.length * 3,
    })
    const grid = buildAcademyGrid({
      careerId: sc.career.id,
      seasonYear: 2028,
      candidateTeams: cand,
      pool,
      previousSeason: null,
    })
    return { cand, grid, posts: countGridPosts(grid.teams), sc }
  }

  const dyn10 = runDyn(10)
  check(
    'ADG-11',
    'Com 10 equipes na F1, a Academy forma 23 equipes com 69 postos preenchidos',
    dyn10.cand.length === 23 &&
      dyn10.grid.teams.length === 23 &&
      dyn10.posts.titulares === 46 &&
      dyn10.posts.reservas === 23,
    `Academy=${dyn10.cand.length} titulares=${dyn10.posts.titulares} reservas=${dyn10.posts.reservas}`,
  )

  const dyn12 = runDyn(12)
  check(
    'ADG-12',
    'Com 12 equipes na F1, a Academy forma 21 equipes com 63 postos preenchidos',
    dyn12.cand.length === 21 &&
      dyn12.grid.teams.length === 21 &&
      dyn12.posts.titulares === 42 &&
      dyn12.posts.reservas === 21,
    `Academy=${dyn12.cand.length} titulares=${dyn12.posts.titulares} reservas=${dyn12.posts.reservas}`,
  )

  check(
    'ADG-13',
    'Limites minTeams/maxTeams não restringem a regra "todas as não-F1" (21 e 23 dentro de 6–32; seleção nunca cortada por teto fixo)',
    ACADEMY_SERIES_CONFIG.minTeams <= 21 &&
      ACADEMY_SERIES_CONFIG.maxTeams >= 23 &&
      dyn10.cand.length === dyn10.grid.teams.length &&
      dyn12.cand.length === dyn12.grid.teams.length,
    `min=${ACADEMY_SERIES_CONFIG.minTeams} max=${ACADEMY_SERIES_CONFIG.maxTeams}`,
  )

  // -------------------------------------------------------------------------
  // ADG-14: Carreira NOVA — Academy completa desde a primeira temporada
  // -------------------------------------------------------------------------
  const fresh = buildScenario(11)
  const freshStore = createMockStore()
  freshStore.setInitialState(fresh.careerState)
  const init1 = await academySeriesService.ensureAcademySeasonInitialized({
    career: fresh.career,
    careerState: fresh.careerState,
    seasonYear: 2026,
    adapter: freshStore.adapter,
  })
  const season1 = init1.season as AcademySeasonRecord | null
  check(
    'ADG-14',
    'Carreira nova: Academy iniciada na 1ª temporada com 22 equipes, 66 pilotos e recibo',
    Boolean(season1) &&
      season1!.teams.length === 22 &&
      init1.receiptCreated === true &&
      freshStore.receipts.length === 1,
    `equipes=${season1?.teams.length ?? 0} recibo=${init1.receiptCreated}`,
  )

  // -------------------------------------------------------------------------
  // ADG-15: Persistência/recarga + idempotência (reprocesso não duplica)
  //
  // Diagnóstico da falha anterior: a asserção comparava o ledger do cenário
  // "carreira nova" (tempo 2026) com `gen1.length` — os novatos do cenário
  // PRINCIPAL (tempo 2028). São eventos de geração DISTINTOS: o corte de jovens
  // do catálogo é por idade ≤ 23 anos do ano da temporada, então 2026 e 2028
  // produzem contagens legítimas diferentes (19 vs 39). O contrato funcional
  // (idempotência por evento careerId+seasonYear) exige estabilidade DENTRO do
  // mesmo evento — mesma contagem e mesmos IDs no reprocesso — não igualdade
  // entre eventos diferentes. Correção: comparar com o PRÓPRIO 1º processamento
  // deste cenário, e exercitar 3 processamentos + retomada após interrupção.
  // -------------------------------------------------------------------------
  const reloaded = freshStore.getState() as CareerStateRecord
  const freshLedger1 = (reloaded?.contracts_ledger || {}) as ContractsLedger
  const freshRookieIds1 = ((freshLedger1.generatedRookies || []) as any[]).map((r) =>
    String(r?.id || r?.driverId || ''),
  )
  const freshRookiesCount1 = freshRookieIds1.length

  const init2 = await academySeriesService.ensureAcademySeasonInitialized({
    career: fresh.career,
    careerState: reloaded as CareerStateRecord,
    seasonYear: 2026,
    adapter: freshStore.adapter,
  })
  const ledgerAfter1 = ((freshStore.getState() as CareerStateRecord).contracts_ledger ||
    {}) as ContractsLedger
  const rookieIdsAfter2 = ((ledgerAfter1.generatedRookies || []) as any[]).map((r) =>
    String(r?.id || r?.driverId || ''),
  )
  const rookiesAfter1 = rookieIdsAfter2.length
  const season2 = init2.season as AcademySeasonRecord | null
  const sameTeams =
    JSON.stringify((season2?.teams || []).map((t) => t.teamId)) ===
    JSON.stringify((season1?.teams || []).map((t) => t.teamId))
  const sameRookieIds = JSON.stringify(rookieIdsAfter2) === JSON.stringify(freshRookieIds1)

  // Terceiro processamento: salvar/recarregar de novo e reprocessar mais uma vez.
  const reloaded2 = freshStore.getState() as CareerStateRecord
  await academySeriesService.ensureAcademySeasonInitialized({
    career: fresh.career,
    careerState: reloaded2 as CareerStateRecord,
    seasonYear: 2026,
    adapter: freshStore.adapter,
  })
  const ledgerAfter2 = ((freshStore.getState() as CareerStateRecord).contracts_ledger ||
    {}) as ContractsLedger
  const rookieIdsAfter3 = ((ledgerAfter2.generatedRookies || []) as any[]).map((r) =>
    String(r?.id || r?.driverId || ''),
  )
  const thirdStable =
    rookieIdsAfter3.length === freshRookiesCount1 &&
    JSON.stringify(rookieIdsAfter3) === JSON.stringify(freshRookieIds1)

  // Retomada após interrupção simulada — auto-cura pelo lote canônico (lote
  // presente, registros parciais, temporada ainda não persistida). A retomada
  // deve completar os registros DO PRÓPRIO lote (mesmos IDs), sem duplicar
  // nem gerar registros divergentes. Cobertura integrada ao ADG-15 (suíte
  // ADG-01..17 mantém 17 resultados).
  const interruptedStore = createMockStore()
  const interruptedLedger: any = JSON.parse(JSON.stringify(freshLedger1))
  interruptedLedger.academyState = {
    ...(interruptedLedger.academyState || {}),
    seasons: {},
  }
  interruptedLedger.generatedRookies = (interruptedLedger.generatedRookies || []).slice(0, 10)
  interruptedStore.setInitialState({
    ...fresh.careerState,
    contracts_ledger: interruptedLedger,
  } as CareerStateRecord)
  const initHeal = await academySeriesService.ensureAcademySeasonInitialized({
    career: fresh.career,
    careerState: interruptedStore.getState() as CareerStateRecord,
    seasonYear: 2026,
    adapter: interruptedStore.adapter,
  })
  const healedLedger = ((interruptedStore.getState() as CareerStateRecord).contracts_ledger ||
    {}) as ContractsLedger
  const healedRookieIds = ((healedLedger.generatedRookies || []) as any[]).map((r) =>
    String(r?.id || r?.driverId || ''),
  )
  const healedUnique = new Set(healedRookieIds).size === healedRookieIds.length
  const healedMatchesBatch =
    JSON.stringify([...healedRookieIds].sort((a, b) => a.localeCompare(b))) ===
    JSON.stringify([...freshRookieIds1].sort((a, b) => a.localeCompare(b)))
  const healSeasonOk =
    (initHeal.season as AcademySeasonRecord | null)?.teams?.length === 22 &&
    initHeal.receiptCreated === true &&
    interruptedStore.receipts.length === 1

  check(
    'ADG-15',
    'Salvar/recarregar mantém os mesmos elencos; reprocesso idempotente não duplica (3 processamentos: mesma contagem e mesmos IDs); retomada após interrupção simulada completa pelo lote canônico sem duplicar nem perder',
    init2.receiptCreated === false &&
      sameTeams &&
      season2!.teams.length === 22 &&
      rookiesAfter1 === freshRookiesCount1 &&
      sameRookieIds &&
      thirdStable &&
      freshStore.receipts.length === 1 &&
      healedRookieIds.length === freshRookiesCount1 &&
      healedUnique &&
      healedMatchesBatch &&
      healSeasonOk,
    `recibos=${freshStore.receipts.length} rookies1ªExec=${freshRookiesCount1} reproc2=${rookiesAfter1} reproc3=${rookieIdsAfter3.length} idsEstáveis=${sameRookieIds && thirdStable} · interrupção: antes=${interruptedLedger.generatedRookies.length} após=${healedRookieIds.length} únicos=${healedUnique} mesmosIds=${healedMatchesBatch} reciboRetomada=${interruptedStore.receipts.length}`,
  )

  // -------------------------------------------------------------------------
  // ADG-16/17: Carreira EXISTENTE — 2027 legado preservado, ampliação só em 2028
  // -------------------------------------------------------------------------
  const existing = buildScenario(11)
  const legacy2027: AcademySeasonRecord = {
    seasonYear: 2027,
    label: 'Fórmula Academy 2027',
    teams: academyTeams.slice(0, 8).map((t) => ({
      ...t,
      driver1Id: 'leg_2027_d1',
      driver2Id: 'leg_2027_d2',
      reserveDriverId: 'leg_2027_res',
      solvencyTier: 'MEDIUM' as const,
      engineSpec: ACADEMY_SERIES_CONFIG.specEngineId,
    })),
    driverStandings: [
      {
        position: 1,
        driverId: 'leg_2027_d1',
        driverName: 'Legado 2027',
        teamId: 'leg_team',
        teamName: 'Legado',
        points: 150,
        wins: 5,
        podiums: 9,
        poles: 4,
        dnfs: 0,
        racesCount: 12,
        seasonYear: 2027,
      },
    ],
    teamStandings: [],
    rounds: [
      {
        roundNumber: 1,
        winnerDriverId: 'leg_2027_d1',
        winnerDriverName: 'Legado 2027',
        podiumDriverIds: [],
      },
    ],
    marketMoves: [],
    completedAt: '2027-12-01T00:00:00Z',
    isCompleted: true,
    currentRound: 12,
  }
  const existingLedger = {
    ...(existing.careerState.contracts_ledger as ContractsLedger),
    academyState: {
      seasons: { '2027': legacy2027 },
      driversRegistry: {},
      processedRounds: [],
    } as unknown as AcademySeriesState,
  }
  const existingState: CareerStateRecord = {
    ...existing.careerState,
    contracts_ledger: existingLedger,
  }
  const existingStore = createMockStore()
  existingStore.setInitialState(existingState)
  const init2028 = await academySeriesService.ensureAcademySeasonInitialized({
    career: existing.career,
    careerState: existingState,
    seasonYear: 2028,
    adapter: existingStore.adapter,
  })
  const finalLedger = ((existingStore.getState() as CareerStateRecord).contracts_ledger ||
    {}) as ContractsLedger
  const finalAcademy = finalLedger.academyState as AcademySeriesState
  const preserved2027 =
    JSON.stringify(finalAcademy?.seasons?.['2027'] || {}) === JSON.stringify(legacy2027)
  const season2028 = finalAcademy?.seasons?.['2028'] as AcademySeasonRecord | undefined
  check(
    'ADG-16',
    'Carreira existente: temporada 2027 em andamento preservada byte a byte; ampliação somente na formação de 2028',
    preserved2027 && season2028?.teams.length === 22,
    `2027 intacto=${preserved2027} equipes2028=${season2028?.teams.length ?? 0}`,
  )

  const legacyStandingIntact =
    finalAcademy?.seasons?.['2027']?.driverStandings?.[0]?.driverId === 'leg_2027_d1' &&
    finalAcademy?.seasons?.['2027']?.isCompleted === true
  check(
    'ADG-17',
    'Classificação e histórico da Academy 2027 permanecem intactos após iniciar 2028',
    legacyStandingIntact && init2028.receiptCreated === true,
    `campeao2027=${finalAcademy?.seasons?.['2027']?.driverStandings?.[0]?.driverId}`,
  )

  return { passed, failed, results }
}
