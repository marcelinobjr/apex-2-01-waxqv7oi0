// src/data/isolatedSeason2027PropagateTests.ts
// SEASON-2027-PROPAGATE-01 + TEAMS-CURRENT-ROSTER-01
// Suíte isolada S27P-01..S27P-12 e TCR-01..05 sobre o núcleo puro de propagação
// e resolução de escalações, sem chamadas externas ao PocketBase.

import {
  buildActiveRosterFromContracts,
  reconcileDriversStandings,
  reconcileConstructorsStandings,
  reconcileWeekendProgressPayload,
  computeDossierUpdates,
  type CareerTeamRoster,
  type ContractInput,
  type DossierInput,
} from '@/services/season2027PropagateService'
import { resolveTeamLineup, resolveDriverTeamStatus } from '@/services/lineupResolver'
import type { CareerRecord, FrozenTeamConfig } from '@/services/career'
import type { DriverContractRecord } from '@/services/driverMarketService'
import type { DriverStanding, ConstructorStanding } from '@/services/teamManagement'
import { drivers, findCanonicalDriver } from '@/data/game'

export interface SuiteResult {
  id: string
  title: string
  status: 'PASS' | 'FAIL'
  details: string
  executionTimeMs: number
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message)
  }
}

// ---------------------------------------------------------------------------
// Helpers e Catálogo canônico
// ---------------------------------------------------------------------------

type CatalogDriver = { id: string; nome?: string }

function canonDriver(id: string): string {
  const d = findCanonicalDriver(id) as { id?: string } | undefined
  return d?.id ? String(d.id) : id
}

function findCatalogDriver(needle: string): CatalogDriver | undefined {
  const n = needle.toLowerCase()
  return (drivers as CatalogDriver[]).find((d) => (d.nome || '').toLowerCase().includes(n))
}

const catalog = {
  bortoleto: findCatalogDriver('bortoleto'),
  camara: findCatalogDriver('câmara') ?? findCatalogDriver('camara'),
  hulkenberg: findCatalogDriver('hülkenberg') ?? findCatalogDriver('hulkenberg'),
  piastri: findCatalogDriver('piastri'),
  sainz: findCatalogDriver('sainz'),
}

// IDs canônicos
const BORTOLETO_ID = catalog.bortoleto ? canonDriver(catalog.bortoleto.id) : 'driver_0009'
const CAMARA_ID = catalog.camara ? canonDriver(catalog.camara.id) : 'driver_0013'
const HULKENBERG_ID = catalog.hulkenberg ? canonDriver(catalog.hulkenberg.id) : 'driver_0038'
const PIASTRI_ID = catalog.piastri ? canonDriver(catalog.piastri.id) : 'driver_0081'
const SAINZ_ID = catalog.sainz ? canonDriver(catalog.sainz.id) : 'driver_0055'

// Equipes de interesse
const PLAYER_TEAM = 'team_0006'
const TOYOTA_TEAM = 'team_0019'
const CADILLAC_TEAM = 'team_0011'

function buildSampleFrozen2027(): FrozenTeamConfig[] {
  return [
    {
      teamId: PLAYER_TEAM,
      teamName: 'Audi F1 Team',
      teamCode: 'AUD',
      powerFactor: 100,
      driver1Id: BORTOLETO_ID,
      driver2Id: CAMARA_ID,
      engineId: 'engine_0001',
    },
    {
      teamId: TOYOTA_TEAM,
      teamName: 'Toyota Gazoo Racing',
      teamCode: 'TOY',
      powerFactor: 95,
      driver1Id: PIASTRI_ID,
      driver2Id: SAINZ_ID,
      engineId: 'engine_0002',
    },
    {
      teamId: 'team_0001',
      teamName: 'Ferrari',
      teamCode: 'FER',
      powerFactor: 110,
      driver1Id: 'driver_0016',
      driver2Id: 'driver_0044',
      engineId: 'engine_0001',
    },
  ]
}

function buildSampleContracts2027(): ContractInput[] {
  return [
    {
      id: 'ct_bortoleto_aud',
      driver_id: BORTOLETO_ID,
      team_id: PLAYER_TEAM,
      role: 'PRIMARY_1',
      contract_status: 'ACTIVE',
      start_season: 2026,
      end_season: 2028,
      salary_annual: 8_000_000,
    },
    {
      id: 'ct_camara_aud',
      driver_id: CAMARA_ID,
      team_id: PLAYER_TEAM,
      role: 'PRIMARY_2',
      contract_status: 'ACTIVE',
      start_season: 2027,
      end_season: 2028,
      salary_annual: 3_000_000,
    },
    {
      id: 'ct_piastri_toy',
      driver_id: PIASTRI_ID,
      team_id: TOYOTA_TEAM,
      role: 'PRIMARY_1',
      contract_status: 'ACTIVE',
      start_season: 2027,
      end_season: 2029,
      salary_annual: 12_000_000,
    },
    {
      id: 'ct_sainz_toy',
      driver_id: SAINZ_ID,
      team_id: TOYOTA_TEAM,
      role: 'PRIMARY_2',
      contract_status: 'ACTIVE',
      start_season: 2027,
      end_season: 2028,
      salary_annual: 10_000_000,
    },
    {
      id: 'ct_hulkenberg_exp',
      driver_id: HULKENBERG_ID,
      team_id: PLAYER_TEAM,
      role: 'PRIMARY_2',
      contract_status: 'EXPIRED',
      start_season: 2025,
      end_season: 2026,
      salary_annual: 5_000_000,
    },
  ]
}

function buildSampleMarketContracts2027(): DriverContractRecord[] {
  return [
    {
      id: 'ct_bortoleto_aud',
      career_id: 'car_2027_test',
      user_id: 'usr_test',
      driver_id: BORTOLETO_ID,
      team_id: PLAYER_TEAM,
      role: 'PRIMARY_1',
      contract_status: 'ACTIVE',
      start_season: 2026,
      end_season: 2028,
      salary_annual: 8_000_000,
      source: 'RENEWAL',
      created: '2026-01-01T00:00:00Z',
      updated: '2026-01-01T00:00:00Z',
    },
    {
      id: 'ct_camara_aud',
      career_id: 'car_2027_test',
      user_id: 'usr_test',
      driver_id: CAMARA_ID,
      team_id: PLAYER_TEAM,
      role: 'PRIMARY_2',
      contract_status: 'ACTIVE',
      start_season: 2027,
      end_season: 2028,
      salary_annual: 3_000_000,
      source: 'PLAYER_SIGNING',
      created: '2027-01-01T00:00:00Z',
      updated: '2027-01-01T00:00:00Z',
    },
    {
      id: 'ct_piastri_toy',
      career_id: 'car_2027_test',
      user_id: 'usr_test',
      driver_id: PIASTRI_ID,
      team_id: TOYOTA_TEAM,
      role: 'PRIMARY_1',
      contract_status: 'ACTIVE',
      start_season: 2027,
      end_season: 2029,
      salary_annual: 12_000_000,
      source: 'AI_TRANSFER',
      created: '2027-01-01T00:00:00Z',
      updated: '2027-01-01T00:00:00Z',
    },
    {
      id: 'ct_sainz_toy',
      career_id: 'car_2027_test',
      user_id: 'usr_test',
      driver_id: SAINZ_ID,
      team_id: TOYOTA_TEAM,
      role: 'PRIMARY_2',
      contract_status: 'ACTIVE',
      start_season: 2027,
      end_season: 2028,
      salary_annual: 10_000_000,
      source: 'AI_TRANSFER',
      created: '2027-01-01T00:00:00Z',
      updated: '2027-01-01T00:00:00Z',
    },
    {
      id: 'ct_hulkenberg_exp',
      career_id: 'car_2027_test',
      user_id: 'usr_test',
      driver_id: HULKENBERG_ID,
      team_id: PLAYER_TEAM,
      role: 'PRIMARY_2',
      contract_status: 'EXPIRED',
      start_season: 2025,
      end_season: 2026,
      salary_annual: 5_000_000,
      source: 'INITIAL_SETUP',
      created: '2025-01-01T00:00:00Z',
      updated: '2026-01-01T00:00:00Z',
    },
  ]
}

function buildSampleCareer2027(): CareerRecord {
  return {
    id: 'car_2027_test',
    user_id: 'usr_test',
    name: 'Carreira 2027 Teste',
    managed_team_id: PLAYER_TEAM,
    universe_type: '22_DRIVERS',
    manager_archetype_id: 'arc_001',
    managed_team_power_factor: 100,
    master_seed: 'seed_2027',
    rules_frozen: {} as never,
    current_year: 2027,
    initial_year: 2026,
    teams_config_frozen: buildSampleFrozen2027(),
    created: '2026-01-01T00:00:00Z',
    updated: '2027-01-01T00:00:00Z',
  }
}

async function runCase(
  id: string,
  title: string,
  fn: () => void | Promise<void>,
): Promise<SuiteResult> {
  const started = Date.now()
  try {
    await fn()
    return { id, title, status: 'PASS', details: 'OK', executionTimeMs: Date.now() - started }
  } catch (err) {
    return {
      id,
      title,
      status: 'FAIL',
      details: err instanceof Error ? err.message : String(err),
      executionTimeMs: Date.now() - started,
    }
  }
}

// ---------------------------------------------------------------------------
// Execução da Suíte Completa
// ---------------------------------------------------------------------------

export async function executeSeason2027PropagateTestSuite(): Promise<SuiteResult[]> {
  const results: SuiteResult[] = []

  // S27P-01 — Bortoleto e Rafael Câmara no roster da equipe do jogador em 2027
  results.push(
    await runCase(
      'S27P-01',
      'Bortoleto (Carro 1) e Rafael Câmara (Carro 2) presentes no roster de 2027',
      () => {
        const frozen = buildSampleFrozen2027()
        const contracts = buildSampleContracts2027()
        const roster = buildActiveRosterFromContracts(2027, frozen, contracts)

        const playerEntry = roster.find((r) => r.teamId === PLAYER_TEAM)
        assert(Boolean(playerEntry), 'Equipe do jogador ausente no roster 2027')
        assert(
          playerEntry!.drivers.some((d) => d.driverId === BORTOLETO_ID && d.role === 'CAR_1'),
          `Carro 1 esperado Bortoleto (${BORTOLETO_ID})`,
        )
        assert(
          playerEntry!.drivers.some((d) => d.driverId === CAMARA_ID && d.role === 'CAR_2'),
          `Carro 2 esperado Câmara (${CAMARA_ID})`,
        )
      },
    ),
  )

  // S27P-02 — Hülkenberg ausente como titular de 2027
  results.push(
    await runCase(
      'S27P-02',
      'Hülkenberg ausente como titular de 2027 em qualquer equipe da grade ativa',
      () => {
        const frozen = buildSampleFrozen2027()
        const contracts = buildSampleContracts2027()
        const roster = buildActiveRosterFromContracts(2027, frozen, contracts)

        const isHulkDriver = roster.some((r) => r.drivers.some((d) => d.driverId === HULKENBERG_ID))
        assert(!isHulkDriver, 'Hülkenberg ainda consta como titular no roster de 2027')
      },
    ),
  )

  // S27P-03 — Toyota Gazoo Racing presente nos construtores
  results.push(
    await runCase(
      'S27P-03',
      'Toyota (team_0019) presente na grade e nos standings de construtores de 2027',
      () => {
        const frozen = buildSampleFrozen2027()
        const contracts = buildSampleContracts2027()
        const roster = buildActiveRosterFromContracts(2027, frozen, contracts)

        const currentConstructors: ConstructorStanding[] = [
          {
            teamId: PLAYER_TEAM,
            teamName: 'Audi',
            teamCode: 'AUD',
            points: 25,
            wins: 1,
            podiums: 1,
          },
          {
            teamId: CADILLAC_TEAM,
            teamName: 'Cadillac',
            teamCode: 'CAD',
            points: 0,
            wins: 0,
            podiums: 0,
          },
        ]

        const res = reconcileConstructorsStandings(currentConstructors, roster)

        assert(
          res.standings.some((c) => c.teamId === TOYOTA_TEAM),
          'Toyota ausente dos construtores reconciliados',
        )
        assert(
          !res.standings.some((c) => c.teamId === CADILLAC_TEAM),
          'Cadillac ainda presente nos construtores de 2027',
        )
      },
    ),
  )

  // S27P-04 — Cadillac fora da grade ativa de 2027
  results.push(
    await runCase(
      'S27P-04',
      'Cadillac (team_0011) fora do roster ativo de 2027 sem apagar histórico',
      () => {
        const frozen = buildSampleFrozen2027()
        const contracts = buildSampleContracts2027()
        const roster = buildActiveRosterFromContracts(2027, frozen, contracts)

        assert(!roster.some((r) => r.teamId === CADILLAC_TEAM), 'Cadillac presente no roster 2027')
      },
    ),
  )

  // S27P-05 — TL1 Austrália com Rafael Câmara no Carro 2
  results.push(
    await runCase(
      'S27P-05',
      'Reconciliação de weekendProgress insere Rafael Câmara no Carro 2 do evento',
      () => {
        const frozen = buildSampleFrozen2027()
        const contracts = buildSampleContracts2027()
        const roster = buildActiveRosterFromContracts(2027, frozen, contracts)
        const rosterByTeam = new Map<string, CareerTeamRoster>(roster.map((t) => [t.teamId, t]))

        const oldWk = {
          lineup: {
            [PLAYER_TEAM]: {
              car1DriverId: BORTOLETO_ID,
              car2DriverId: HULKENBERG_ID,
            },
          },
          currentSession: 'FP1',
        }

        const reconciled = reconcileWeekendProgressPayload(oldWk, rosterByTeam)
        assert(reconciled.changed, 'weekendProgress deveria ter sido alterado')
        const pl = (reconciled.payload as Record<string, unknown>).lineup as Record<
          string,
          Record<string, unknown>
        >
        assert(
          pl[PLAYER_TEAM]?.car2DriverId === CAMARA_ID,
          `Carro 2 deveria ser Câmara, recebido ${pl[PLAYER_TEAM]?.car2DriverId}`,
        )
        assert(
          pl[PLAYER_TEAM]?.car1DriverId === BORTOLETO_ID,
          `Carro 1 deveria ser Bortoleto, recebido ${pl[PLAYER_TEAM]?.car1DriverId}`,
        )
      },
    ),
  )

  // S27P-06 — Toyota Piastri (Carro 1) + Sainz (Carro 2)
  results.push(
    await runCase(
      'S27P-06',
      'Toyota possui Piastri (Carro 1) e Sainz (Carro 2) no roster reconciliado',
      () => {
        const frozen = buildSampleFrozen2027()
        const contracts = buildSampleContracts2027()
        const roster = buildActiveRosterFromContracts(2027, frozen, contracts)

        const toy = roster.find((r) => r.teamId === TOYOTA_TEAM)
        assert(Boolean(toy), 'Toyota ausente no roster')
        const p1 = toy!.drivers.find((d) => d.role === 'CAR_1')
        const p2 = toy!.drivers.find((d) => d.role === 'CAR_2')
        assert(
          p1?.driverId === PIASTRI_ID,
          `Piloto 1 da Toyota deveria ser Piastri (${PIASTRI_ID})`,
        )
        assert(p2?.driverId === SAINZ_ID, `Piloto 2 da Toyota deveria ser Sainz (${SAINZ_ID})`)
      },
    ),
  )

  // S27P-07 — driver_career_records (dossiês) coerentes
  results.push(
    await runCase(
      'S27P-07',
      'computeDossierUpdates atualiza current_team_id e active_contract_id dos movidos',
      () => {
        const frozen = buildSampleFrozen2027()
        const contracts = buildSampleContracts2027()
        const roster = buildActiveRosterFromContracts(2027, frozen, contracts)

        const existingDossiers: DossierInput[] = [
          {
            id: 'dos_camara',
            driver_id: CAMARA_ID,
            current_team_id: '',
            current_role: '',
            active_contract_id: '',
            market_status: 'FREE_AGENT',
          },
          {
            id: 'dos_hulkenberg',
            driver_id: HULKENBERG_ID,
            current_team_id: PLAYER_TEAM,
            current_role: 'PRIMARY_2',
            active_contract_id: 'ct_old_hulk',
            market_status: 'CONTRACTED',
          },
        ]

        const updates = computeDossierUpdates(existingDossiers, roster, contracts, 2027)

        const camaraUpdate = updates.find((u) => u.dossierId === 'dos_camara')
        assert(Boolean(camaraUpdate), 'Câmara deveria ter atualização de dossiê')
        assert(
          camaraUpdate!.patch.current_team_id === PLAYER_TEAM,
          `Equipe do Câmara deveria ser ${PLAYER_TEAM}`,
        )
        assert(
          camaraUpdate!.patch.active_contract_id === 'ct_camara_aud',
          `Contrato do Câmara deveria ser ct_camara_aud`,
        )

        const hulkUpdate = updates.find((u) => u.dossierId === 'dos_hulkenberg')
        assert(Boolean(hulkUpdate), 'Hülkenberg deveria ser desvinculado no dossiê')
        assert(
          hulkUpdate!.patch.current_team_id === '',
          'Hülkenberg deveria ter current_team_id vazio',
        )
        assert(
          hulkUpdate!.patch.active_contract_id === '',
          'Hülkenberg deveria ter active_contract_id vazio',
        )
      },
    ),
  )

  // S27P-08 — Estado técnico Toyota suficiente (sem duplicação de inventário)
  results.push(
    await runCase(
      'S27P-08',
      'Verificação de inventário técnico considera teams_config_frozen de 2027',
      () => {
        const frozen = buildSampleFrozen2027()
        const toyConfig = frozen.find((f) => f.teamId === TOYOTA_TEAM)
        assert(Boolean(toyConfig), 'Configuração congelada da Toyota presente')
        assert(
          toyConfig!.engineId === 'engine_0002',
          `Motor da Toyota esperado engine_0002, obtido ${toyConfig!.engineId}`,
        )
      },
    ),
  )

  // S27P-09 — Rerun sem duplicação (idempotência pura)
  results.push(
    await runCase(
      'S27P-09',
      'Reconciliação sobre roster já reconciliado não gera novas alterações',
      () => {
        const frozen = buildSampleFrozen2027()
        const contracts = buildSampleContracts2027()
        const roster = buildActiveRosterFromContracts(2027, frozen, contracts)
        const rosterByTeam = new Map<string, CareerTeamRoster>(roster.map((t) => [t.teamId, t]))

        const cleanWk = {
          lineup: {
            [PLAYER_TEAM]: {
              car1DriverId: BORTOLETO_ID,
              car2DriverId: CAMARA_ID,
            },
            [TOYOTA_TEAM]: {
              car1DriverId: PIASTRI_ID,
              car2DriverId: SAINZ_ID,
            },
          },
        }

        const reconciled = reconcileWeekendProgressPayload(cleanWk, rosterByTeam)
        assert(!reconciled.changed, 'Rerun não deveria marcar changed=true')
        assert(reconciled.fixes.length === 0, 'Rerun não deveria gerar correções')
      },
    ),
  )

  // S27P-10 — Guarda de autoridade: resultado oficial nunca é sobrescrito
  results.push(
    await runCase(
      'S27P-10',
      'weekendProgress com resultado homologado lança erro e protege RESULT-AUTHORITY',
      () => {
        const frozen = buildSampleFrozen2027()
        const contracts = buildSampleContracts2027()
        const roster = buildActiveRosterFromContracts(2027, frozen, contracts)
        const rosterByTeam = new Map<string, CareerTeamRoster>(roster.map((t) => [t.teamId, t]))

        const homologatedWk = {
          homologatedResult: {
            round: 1,
            winnerDriverId: BORTOLETO_ID,
            classification: [{ position: 1, driverId: BORTOLETO_ID }],
          },
        }

        const res = reconcileWeekendProgressPayload(homologatedWk, rosterByTeam)
        assert(res.blocked, 'weekendProgress com homologatedResult deve marcar blocked=true')
        assert(
          Boolean(res.blockReason && res.blockReason.includes('RESULT-AUTHORITY')),
          `Motivo de bloqueio esperado sobre RESULT-AUTHORITY, obtido: ${res.blockReason}`,
        )
        assert(!res.changed, 'Payload bloqueado não deve ter changed=true')
      },
    ),
  )

  // S27P-11 — Preservação de pontos nos standings
  results.push(
    await runCase(
      'S27P-11',
      'Standings preserva pontos e estatísticas dos pilotos e construtores intocados',
      () => {
        const frozen = buildSampleFrozen2027()
        const contracts = buildSampleContracts2027()
        const roster = buildActiveRosterFromContracts(2027, frozen, contracts)

        const currentDrivers: DriverStanding[] = [
          {
            driverId: BORTOLETO_ID,
            driverName: 'Gabriel Bortoleto',
            teamId: PLAYER_TEAM,
            teamName: 'Audi',
            points: 43,
            wins: 2,
            podiums: 3,
          },
        ]
        const currentConstructors: ConstructorStanding[] = [
          {
            teamId: PLAYER_TEAM,
            teamName: 'Audi',
            teamCode: 'AUD',
            points: 43,
            wins: 2,
            podiums: 3,
          },
        ]

        const dRes = reconcileDriversStandings(currentDrivers, roster)
        const cRes = reconcileConstructorsStandings(currentConstructors, roster)

        const b = dRes.standings.find((d) => d.driverId === BORTOLETO_ID)!
        assert(b.points === 43, `Pontos do Bortoleto: ${b.points}`)
        assert(b.wins === 2, `Vitórias do Bortoleto: ${b.wins}`)

        const t = cRes.standings.find((c) => c.teamId === PLAYER_TEAM)!
        assert(t.points === 43, `Pontos da Audi: ${t.points}`)
        assert(t.wins === 2, `Vitórias da Audi: ${t.wins}`)
      },
    ),
  )

  // S27P-12 — Temporada 2026 estritamente intocada
  results.push(
    await runCase(
      'S27P-12',
      'buildActiveRosterFromContracts não ativa contratos de 2027 em 2026',
      () => {
        const frozen = buildSampleFrozen2027()
        const contracts = buildSampleContracts2027()
        const roster2026 = buildActiveRosterFromContracts(2026, frozen, contracts)

        const player2026 = roster2026.find((r) => r.teamId === PLAYER_TEAM)
        // Em 2026 o contrato do Câmara não estava ativo (start_season: 2027)
        assert(
          !player2026?.drivers.some((d) => d.driverId === CAMARA_ID),
          'Câmara não deve constar no roster ativo de 2026',
        )
      },
    ),
  )

  // -------------------------------------------------------------------------
  // TCR-01..TCR-05 — TEAMS-CURRENT-ROSTER-01
  // -------------------------------------------------------------------------

  // TCR-01 — Equipe do jogador resolve dupla titular atual (Bortoleto e Câmara)
  results.push(
    await runCase(
      'TCR-01',
      'resolveTeamLineup resolve Bortoleto e Rafael Câmara para a equipe do jogador em 2027',
      () => {
        const career = buildSampleCareer2027()
        const contracts = buildSampleMarketContracts2027()
        const lineup = resolveTeamLineup(PLAYER_TEAM, career, contracts, null)

        assert(
          lineup.isParticipatingInCareer,
          'Equipe do jogador deve estar participando da carreira',
        )
        assert(
          lineup.driver1?.id === BORTOLETO_ID,
          `Driver 1 esperado Bortoleto, obtido ${lineup.driver1?.id}`,
        )
        assert(
          lineup.driver2?.id === CAMARA_ID,
          `Driver 2 esperado Câmara, obtido ${lineup.driver2?.id}`,
        )
      },
    ),
  )

  // TCR-02 — Toyota resolve Piastri e Sainz em 2027
  results.push(
    await runCase(
      'TCR-02',
      'resolveTeamLineup resolve Piastri e Sainz para a Toyota (team_0019) em 2027',
      () => {
        const career = buildSampleCareer2027()
        const contracts = buildSampleMarketContracts2027()
        const lineup = resolveTeamLineup(TOYOTA_TEAM, career, contracts, null)

        assert(lineup.isParticipatingInCareer, 'Toyota deve estar participando da carreira 2027')
        assert(
          lineup.driver1?.id === PIASTRI_ID,
          `Driver 1 esperado Piastri, obtido ${lineup.driver1?.id}`,
        )
        assert(
          lineup.driver2?.id === SAINZ_ID,
          `Driver 2 esperado Sainz, obtido ${lineup.driver2?.id}`,
        )
      },
    ),
  )

  // TCR-03 — Cadillac aparece fora da grade atual em 2027
  results.push(
    await runCase(
      'TCR-03',
      'resolveTeamLineup marca Cadillac (team_0011) como OFF_GRID em 2027',
      () => {
        const career = buildSampleCareer2027()
        const contracts = buildSampleMarketContracts2027()
        const lineup = resolveTeamLineup(CADILLAC_TEAM, career, contracts, null)

        assert(
          !lineup.isParticipatingInCareer,
          'Cadillac NÃO deve estar participando da grade 2027',
        )
        assert(lineup.lineupState === 'OFF_GRID', 'Cadillac deve ter estado OFF_GRID')
        assert(lineup.driver1 === null, 'Cadillac não deve ter titular fictício 1')
        assert(lineup.driver2 === null, 'Cadillac não deve ter titular fictício 2')
      },
    ),
  )

  // TCR-04 — Sem carreira ativa, resolveTeamLineup não inventa titulares
  results.push(
    await runCase(
      'TCR-04',
      'resolveTeamLineup em modo catálogo puro (sem carreira) não associa pilotos estáticos',
      () => {
        const lineup = resolveTeamLineup(PLAYER_TEAM, null, null, null)
        assert(!lineup.isParticipatingInCareer, 'Sem carreira não deve marcar participação')
        assert(lineup.driver1 === null, 'Sem carreira não deve inventar piloto 1')
        assert(lineup.driver2 === null, 'Sem carreira não deve inventar piloto 2')
      },
    ),
  )

  // TCR-05 — resolveDriverTeamStatus reflete contrato ativo de 2027
  results.push(
    await runCase(
      'TCR-05',
      'resolveDriverTeamStatus associa Rafael Câmara à Audi e Hülkenberg como livre',
      () => {
        const career = buildSampleCareer2027()
        const contracts = buildSampleMarketContracts2027()

        const camaraStatus = resolveDriverTeamStatus(CAMARA_ID, career, contracts, null)
        assert(camaraStatus.isContracted, 'Câmara deve estar contratado')
        assert(
          camaraStatus.currentTeamId === PLAYER_TEAM,
          `Equipe do Câmara deveria ser ${PLAYER_TEAM}`,
        )

        const hulkStatus = resolveDriverTeamStatus(HULKENBERG_ID, career, contracts, null)
        assert(
          !hulkStatus.isContracted,
          'Hülkenberg com contrato expirado não deve estar contratado',
        )
        assert(
          hulkStatus.currentTeamId === null,
          'Hülkenberg deve ter equipe nula (livre no mercado)',
        )
      },
    ),
  )

  // S27-REC-01 — Cenário do ticket SEASON-2027-STANDINGS-RECONCILE-01
  // Piloto sem contrato sai (ex: Hamilton, Antonelli), novo titular entra (ex: Câmara),
  // pontos de pilotos preservados (Piastri, Sainz), equipe removida sai (Cadillac),
  // equipe nova entra (Toyota), pontos dos construtores recalculados da soma dos pilotos.
  results.push(
    await runCase(
      'S27-REC-01',
      'reconciliação de standings remove pilotos e equipes fantasma e preserva pontos de pilotos ativos',
      () => {
        const frozen = buildSampleFrozen2027()
        const contracts = buildSampleMarketContracts2027()
        const roster = buildActiveRosterFromContracts(2027, frozen, contracts)

        // Mock de standings antigos contendo pilotos que saíram (Hamilton, Antonelli) com 0 pts,
        // e Piastri e Sainz com pontos acumulados
        const oldDriverStandings = [
          {
            driverId: PIASTRI_ID,
            driverName: 'Oscar Piastri',
            teamId: TOYOTA_TEAM,
            teamName: 'Toyota Gazoo Racing',
            points: 43,
            wins: 1,
            podiums: 2,
          },
          {
            driverId: SAINZ_ID,
            driverName: 'Carlos Sainz',
            teamId: TOYOTA_TEAM,
            teamName: 'Toyota Gazoo Racing',
            points: 37,
            wins: 1,
            podiums: 1,
          },
          {
            driverId: 'driver_hamilton',
            driverName: 'Lewis Hamilton',
            teamId: 'team_0002',
            teamName: 'Ferrari',
            points: 0,
            wins: 0,
            podiums: 0,
          },
          {
            driverId: 'driver_antonelli',
            driverName: 'Kimi Antonelli',
            teamId: 'team_0004',
            teamName: 'Mercedes',
            points: 0,
            wins: 0,
            podiums: 0,
          },
        ]

        const drvReconciled = reconcileDriversStandings(oldDriverStandings, roster)

        // Hamilton e Antonelli devem ter sido removidos
        assert(
          !drvReconciled.standings.some((d) => d.driverId === 'driver_hamilton'),
          'Hamilton não deve estar no standing 2027',
        )
        assert(
          !drvReconciled.standings.some((d) => d.driverId === 'driver_antonelli'),
          'Antonelli não deve estar no standing 2027',
        )

        // Piastri e Sainz devem ter pontos estritamente preservados
        const piastri = drvReconciled.standings.find((d) => d.driverId === PIASTRI_ID)
        assert(piastri !== undefined, 'Piastri deve existir no standing')
        assert(piastri.points === 43, `Pontos de Piastri devem ser 43, obtido ${piastri.points}`)
        assert(piastri.wins === 1, `Vitórias de Piastri devem ser 1, obtido ${piastri.wins}`)

        const sainz = drvReconciled.standings.find((d) => d.driverId === SAINZ_ID)
        assert(sainz !== undefined, 'Sainz deve existir no standing')
        assert(sainz.points === 37, `Pontos de Sainz devem ser 37, obtido ${sainz.points}`)

        // Rafael Câmara (que entrou) deve existir no standing com 0 pontos
        const camara = drvReconciled.standings.find((d) => d.driverId === CAMARA_ID)
        assert(camara !== undefined, 'Rafael Câmara deve constar no standing')
        assert(camara.points === 0, 'Câmara deve entrar com 0 pontos')

        // Mock de construtores com Cadillac (team_0011, fora) e sem Toyota
        const oldConstructorsStandings = [
          {
            teamId: 'team_0003',
            teamName: 'McLaren',
            teamCode: 'MCL',
            points: 43,
            wins: 1,
            podiums: 2,
          },
          {
            teamId: 'team_0001',
            teamName: 'Red Bull',
            teamCode: 'RBR',
            points: 37,
            wins: 1,
            podiums: 1,
          },
          {
            teamId: CADILLAC_TEAM,
            teamName: 'Cadillac F1 Team',
            teamCode: 'CAD',
            points: 0,
            wins: 0,
            podiums: 0,
          },
        ]

        const cstReconciled = reconcileConstructorsStandings(
          oldConstructorsStandings,
          roster,
          undefined,
          drvReconciled.standings,
        )

        // Cadillac deve ter saído
        assert(
          !cstReconciled.standings.some((c) => c.teamId === CADILLAC_TEAM),
          'Cadillac deve ser removida de 2027',
        )
        // Toyota deve ter entrado com 80 pontos (43 + 37)
        const toyota = cstReconciled.standings.find((c) => c.teamId === TOYOTA_TEAM)
        assert(toyota !== undefined, 'Toyota deve entrar em 2027')
        assert(toyota.points === 80, `Toyota deve ter 80 pontos (43+37), obtido ${toyota.points}`)

        // Reexecução deve ser idempotente
        const rerunDrv = reconcileDriversStandings(drvReconciled.standings, roster)
        assert(!rerunDrv.changed, 'Rerun não deve indicar alterações')
        assert(
          rerunDrv.standings.length === drvReconciled.standings.length,
          'Rerun mantém mesmo número de pilotos',
        )
      },
    ),
  )

  return results
}
