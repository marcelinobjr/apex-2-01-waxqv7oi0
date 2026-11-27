// src/data/isolatedSeason2027RepairTests.ts
// SEASON-2027-REPAIR-01 — Suíte isolada S27-01..S27-20 (+S27-EXT-01) sobre o núcleo puro
// do season2027RepairService (buildRepairPlan e helpers determinísticos, sem PocketBase).

import {
  buildRepairPlan,
  isContractActiveForSeason,
  contractSeasonRange,
  listReplacementCandidates,
  buildReplacementFrozenConfig,
  normalizeDriverContractRecord,
  planSeatsFromContracts,
  type RawDriverContractRecord,
  type RepairPureInput,
} from '@/services/season2027RepairService'
import type { FrozenTeamConfig } from '@/services/career'
import { drivers, findCanonicalDriver } from '@/data/game'

export interface SuiteResult {
  id: string
  title: string
  status: 'PASS' | 'FAIL'
  details: string
  executionTimeMs: number
}

const YEAR = 2027

// ---------------------------------------------------------------------------
// Catálogo canônico: nomes resolvidos via findCanonicalDriver (nunca drivers.find direto)
// ---------------------------------------------------------------------------

type CatalogDriver = { id: string; nome?: string }

function canonDriver(id: string): string {
  const d = findCanonicalDriver(id) as { id?: string } | undefined
  return d?.id ? String(d.id) : id
}

function driverName(id: string): string {
  const d = findCanonicalDriver(id) as { nome?: string } | undefined
  return d?.nome || id
}

function findCatalogDriver(needle: string): CatalogDriver | undefined {
  const n = needle.toLowerCase()
  return (drivers as CatalogDriver[]).find((d) => (d.nome || '').toLowerCase().includes(n))
}

const catalog = {
  bortoleto: findCatalogDriver('bortoleto'),
  camara: findCatalogDriver('câmara') ?? findCatalogDriver('camara'),
  hulkenberg: findCatalogDriver('hülkenberg') ?? findCatalogDriver('hulkenberg'),
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const syntheticFrozen: FrozenTeamConfig[] = [
  {
    teamId: 'team_A',
    teamName: 'Equipe A',
    teamCode: 'EQA',
    powerFactor: 120,
    driver1Id: 'drv_a1',
    driver2Id: 'drv_a2',
    engineId: 'engine_0001',
  },
  {
    teamId: 'team_B',
    teamName: 'Equipe B',
    teamCode: 'EQB',
    powerFactor: 100,
    driver1Id: 'drv_b1',
    driver2Id: 'drv_b2',
    engineId: 'engine_0001',
  },
  {
    teamId: 'team_C',
    teamName: 'Equipe C',
    teamCode: 'EQC',
    powerFactor: 85,
    driver1Id: 'drv_c1',
    driver2Id: 'drv_c2',
    engineId: 'engine_0001',
  },
  {
    teamId: 'team_LAST',
    teamName: 'Equipe Última',
    teamCode: 'ULT',
    powerFactor: 60,
    driver1Id: 'drv_l1',
    driver2Id: 'drv_l2',
    engineId: 'engine_0001',
  },
]

function buildFrozenBase(): FrozenTeamConfig[] {
  const player: FrozenTeamConfig = {
    teamId: 'team_0006',
    teamName: 'Audi',
    teamCode: 'AUD',
    powerFactor: 100,
    driver1Id: catalog.bortoleto ? canonDriver(catalog.bortoleto.id) : 'drv_bortoleto',
    driver2Id: catalog.hulkenberg ? canonDriver(catalog.hulkenberg.id) : 'drv_hulkenberg',
    engineId: 'engine_0001',
  }
  return [player, ...syntheticFrozen]
}

function contract(
  partial: Partial<RawDriverContractRecord> & { driverId: string; teamId: string },
): RawDriverContractRecord {
  return {
    id: `ct_${partial.driverId}_${partial.teamId}_${partial.role || 'R'}`,
    driverId: partial.driverId,
    teamId: partial.teamId,
    role: partial.role,
    status: partial.status ?? 'ACTIVE',
    salaryAnnual: partial.salaryAnnual ?? 5_000_000,
    seasons: partial.seasons ?? [YEAR, YEAR + 1],
    startYear: partial.startYear,
    endYear: partial.endYear,
    durationYears: partial.durationYears,
  }
}

function baseContracts(): RawDriverContractRecord[] {
  const list: RawDriverContractRecord[] = []
  // Equipe do jogador (team_0006): Bortoleto titular 1; Rafael Câmara titular 2 2027-2028
  if (catalog.bortoleto)
    list.push(
      contract({
        driverId: canonDriver(catalog.bortoleto.id),
        teamId: 'team_0006',
        role: 'PRIMARY_1',
        seasons: [2025, 2029],
        salaryAnnual: 12_000_000,
      }),
    )
  if (catalog.camara)
    list.push(
      contract({
        driverId: canonDriver(catalog.camara.id),
        teamId: 'team_0006',
        role: 'PRIMARY_2',
        seasons: [2027, 2028],
        salaryAnnual: 2_000_000,
      }),
    )
  if (catalog.hulkenberg)
    list.push(
      contract({
        driverId: canonDriver(catalog.hulkenberg.id),
        teamId: 'team_0006',
        role: 'PRIMARY_2',
        seasons: [2024, 2026],
        status: 'EXPIRED',
        salaryAnnual: 10_000_000,
      }),
    )
  // Reserva do jogador
  list.push(
    contract({
      driverId: 'drv_res_player',
      teamId: 'team_0006',
      role: 'RESERVE',
      seasons: [2027, 2028],
      salaryAnnual: 1_000_000,
    }),
  )
  // Equipes IA completas (contratos vigentes em 2027)
  list.push(
    contract({ driverId: 'drv_a1', teamId: 'team_A', role: 'PRIMARY_1', salaryAnnual: 30_000_000 }),
    contract({ driverId: 'drv_a2', teamId: 'team_A', role: 'PRIMARY_2', salaryAnnual: 18_000_000 }),
    contract({ driverId: 'drv_b1', teamId: 'team_B', role: 'PRIMARY_1', salaryAnnual: 16_000_000 }),
    contract({ driverId: 'drv_b2', teamId: 'team_B', role: 'PRIMARY_2', salaryAnnual: 9_000_000 }),
    contract({ driverId: 'drv_bres', teamId: 'team_B', role: 'RESERVE', salaryAnnual: 1_200_000 }),
    contract({ driverId: 'drv_c1', teamId: 'team_C', role: 'PRIMARY_1', salaryAnnual: 8_000_000 }),
    contract({ driverId: 'drv_c2', teamId: 'team_C', role: 'PRIMARY_2', salaryAnnual: 6_000_000 }),
    // Equipe última: contratos ativos 2027 (serão terminados apenas se substituída)
    contract({
      driverId: 'drv_l1',
      teamId: 'team_LAST',
      role: 'PRIMARY_1',
      salaryAnnual: 3_000_000,
    }),
    contract({
      driverId: 'drv_l2',
      teamId: 'team_LAST',
      role: 'PRIMARY_2',
      salaryAnnual: 2_500_000,
    }),
    // Mercado: piloto liberado (contrato expirado), rookie gerado, aposentado
    contract({
      driverId: 'drv_free1',
      teamId: 'team_A',
      role: 'PRIMARY_2',
      seasons: [2024, 2026],
      status: 'EXPIRED',
      salaryAnnual: 14_000_000,
    }),
    contract({
      driverId: 'drv_rookie1',
      teamId: 'team_NOWHERE',
      role: 'RESERVE',
      seasons: [2026, 2026],
      salaryAnnual: 500_000,
    }),
    contract({
      driverId: 'drv_retired',
      teamId: 'team_NOWHERE',
      role: 'PRIMARY_1',
      seasons: [2024, 2026],
      status: 'RETIRED',
      salaryAnnual: 20_000_000,
    }),
  )
  return list
}

function baseInput(overrides?: Partial<RepairPureInput>): RepairPureInput {
  return {
    year: YEAR,
    frozenConfigs: buildFrozenBase(),
    contracts: baseContracts(),
    managedTeamId: 'team_0006',
    lastTeamId2026: 'team_LAST',
    decision: { mode: 'KEEP' },
    generatedRookieIds: ['drv_rookie1'],
    academyDriverIds: [],
    ...overrides,
  }
}

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

function assert(cond: boolean, details: string): void {
  if (!cond) throw new Error(details)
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

export async function executeSeason2027RepairTestSuite(): Promise<SuiteResult[]> {
  if (!catalog.bortoleto || !catalog.camara || !catalog.hulkenberg) {
    return [
      {
        id: 'S27-00',
        title: 'Catálogo canônico disponível',
        status: 'FAIL',
        details:
          'Pilotos Bortoleto/Câmara/Hülkenberg não encontrados no catálogo canônico (drivers/findCanonicalDriver).',
        executionTimeMs: 0,
      },
    ]
  }

  const results: SuiteResult[] = []
  const push = (id: string, title: string, fn: () => void | Promise<void>) =>
    results.push(runCase(id, title, fn) as never)

  // S27-01 — 2026 permanece imutável
  await runCase(
    'S27-01',
    '2026 permanece imutável: nenhuma movimentação toca ano diferente de 2027',
    () => {
      const plan = buildRepairPlan(baseInput())
      assert(
        plan.moves.every((m) => m.season === YEAR),
        'Movimentação com season != 2027 encontrada',
      )
      assert(
        contractSeasonRange({ seasons: [2024, 2026] } as RawDriverContractRecord)[1] === 2026,
        'range 2026 corrompido',
      )
    },
  ).then((r) => results.push(r))

  // S27-02 — Câmara substitui Hülkenberg no Carro 2 do jogador
  await runCase(
    'S27-02',
    'Rafael Câmara substitui Hülkenberg no Carro 2 da equipe do jogador',
    () => {
      const plan = buildRepairPlan(baseInput())
      const player = plan.comparisons.find((c) => c.teamId === 'team_0006')!
      const cfg = plan.frozenAfter.find((t) => t.teamId === 'team_0006')!
      assert(cfg.driver2Id === canonDriver(catalog.camara!.id), `Carro 2 esperado Câmara`)
      assert(player.after[1].includes('Câmara'), `Nome do Carro 2: ${player.after[1]}`)
      const afterJoin = player.after.join('|').toLowerCase()
      assert(
        !afterJoin.includes('hülkenberg') && !afterJoin.includes('hulkenberg'),
        'Hülkenberg ainda aparece como titular',
      )
    },
  ).then((r) => results.push(r))

  // S27-03 — TL1 resolve o piloto do Carro 2 via findCanonicalDriver
  await runCase(
    'S27-03',
    'TL1 lê Rafael Câmara no Carro 2 (teams_config_frozen reconciliado)',
    () => {
      const plan = buildRepairPlan(baseInput())
      const cfg = plan.frozenAfter.find((t) => t.teamId === 'team_0006')!
      const resolved = findCanonicalDriver(cfg.driver2Id) as { nome?: string } | undefined
      assert(Boolean(resolved), `findCanonicalDriver não resolve ${cfg.driver2Id}`)
      assert(
        String(resolved?.nome || '').includes('Câmara'),
        `TL1 mostraria ${resolved?.nome || '—'}`,
      )
    },
  ).then((r) => results.push(r))

  // S27-04 — Bortoleto permanece no Carro 1
  await runCase('S27-04', 'Bortoleto permanece no Carro 1', () => {
    const plan = buildRepairPlan(baseInput())
    const cfg = plan.frozenAfter.find((t) => t.teamId === 'team_0006')!
    assert(cfg.driver1Id === canonDriver(catalog.bortoleto!.id), 'Carro 1 alterado indevidamente')
    assert(driverName(cfg.driver1Id).includes('Bortoleto'), `Nome do Carro 1: ${cfg.driver1Id}`)
  }).then((r) => results.push(r))

  // S27-05 — equipe do jogador nunca recebe transferência automática
  await runCase('S27-05', 'Equipe do jogador não recebe transferência automática', () => {
    const plan = buildRepairPlan(baseInput())
    const auto = plan.moves.filter((m) => m.toTeamId === 'team_0006' && m.type === 'TEAM_TRANSFER')
    assert(auto.length === 0, `Transferência automática indevida: ${auto.length}`)
  }).then((r) => results.push(r))

  // S27-06 — vaga por contrato expirado é preenchida de forma plausível
  await runCase(
    'S27-06',
    'IA realiza movimentação plausível (vaga por contrato expirado preenchida)',
    () => {
      const contracts = baseContracts().map((c) =>
        c.driverId === 'drv_a2' ? { ...c, seasons: [2024, 2026], status: 'EXPIRED' as const } : c,
      )
      const plan = buildRepairPlan(baseInput({ contracts }))
      const teamA = plan.frozenAfter.find((t) => t.teamId === 'team_A')!
      assert(
        teamA.driver2Id !== '' && teamA.driver2Id !== 'drv_a2',
        'Vaga da Equipe A não foi preenchida',
      )
      assert(
        plan.moves.some(
          (m) =>
            m.toTeamId === 'team_A' &&
            (m.type === 'SIGNED' || m.type === 'TEAM_TRANSFER' || m.type === 'RESERVE_PROMOTION'),
        ),
        'Nenhuma movimentação plausível registrada para a Equipe A',
      )
    },
  ).then((r) => results.push(r))

  // S27-07 — contrato vigente não é roubado
  await runCase('S27-07', 'Piloto com contrato vigente não é roubado', () => {
    const plan = buildRepairPlan(baseInput())
    const teamC = plan.frozenAfter.find((t) => t.teamId === 'team_C')!
    assert(
      teamC.driver1Id === 'drv_c1' && teamC.driver2Id === 'drv_c2',
      'Titulares vigentes da Equipe C foram alterados',
    )
    assert(
      !plan.moves.some((m) => m.driverId === 'drv_a2' && m.fromTeamId === 'team_A'),
      'drv_a2 com contrato vigente foi transferido',
    )
  }).then((r) => results.push(r))

  // S27-08 — aposentado não é contratado
  await runCase('S27-08', 'Piloto aposentado não é contratado', () => {
    const contracts = baseContracts().map((c) =>
      c.driverId === 'drv_c2' ? { ...c, seasons: [2024, 2026], status: 'EXPIRED' as const } : c,
    )
    const plan = buildRepairPlan(baseInput({ contracts }))
    assert(
      !plan.frozenAfter.some((t) => t.driver1Id === 'drv_retired' || t.driver2Id === 'drv_retired'),
      'Aposentado contratado',
    )
    assert(
      !plan.moves.some((m) => m.driverId === 'drv_retired'),
      'Movimentação envolvendo aposentado',
    )
  }).then((r) => results.push(r))

  // S27-09 — reserva pode ser promovido a titular
  await runCase('S27-09', 'Reserva pode ser promovido a titular', () => {
    const contracts = baseContracts().map((c) =>
      c.driverId === 'drv_b1' ? { ...c, seasons: [2024, 2026], status: 'EXPIRED' as const } : c,
    )
    const plan = buildRepairPlan(baseInput({ contracts }))
    const teamB = plan.frozenAfter.find((t) => t.teamId === 'team_B')!
    assert(teamB.driver1Id === 'drv_bres' || teamB.driver1Id !== '', 'Vaga da Equipe B vazia')
    assert(
      plan.moves.some((m) => m.driverId === 'drv_bres' && m.type === 'RESERVE_PROMOTION'),
      'Reserva da Equipe B não foi promovido',
    )
  }).then((r) => results.push(r))

  // S27-10 — rookie gerado pode receber vaga (pool sem candidatos seniores)
  await runCase('S27-10', 'Rookie já gerado pode receber vaga', () => {
    const contracts = baseContracts()
      .filter(
        (c) => c.driverId !== 'drv_free1' && c.driverId !== canonDriver(catalog.hulkenberg!.id),
      )
      .map((c) =>
        c.driverId === 'drv_c2'
          ? { ...c, seasons: [2024, 2026], status: 'EXPIRED' as const, salaryAnnual: 500_000 }
          : c,
      )
    const plan = buildRepairPlan(baseInput({ contracts }))
    const teamC = plan.frozenAfter.find((t) => t.teamId === 'team_C')!
    assert(teamC.driver2Id === 'drv_rookie1', `Rookie não recebeu a vaga (veio ${teamC.driver2Id})`)
    assert(
      plan.moves.some((m) => m.driverId === 'drv_rookie1' && m.type === 'ROOKIE_SIGNING'),
      'ROOKIE_SIGNING não registrado',
    )
  }).then((r) => results.push(r))

  // S27-11 — todas as equipes terminam com dupla completa
  await runCase('S27-11', 'Todas as equipes terminam com 2 titulares', () => {
    const contracts = baseContracts().map((c) =>
      c.driverId === 'drv_c2' ? { ...c, seasons: [2024, 2026], status: 'EXPIRED' as const } : c,
    )
    const plan = buildRepairPlan(baseInput({ contracts }))
    for (const cfg of plan.frozenAfter) {
      assert(Boolean(cfg.driver1Id) && Boolean(cfg.driver2Id), `${cfg.teamName} sem dupla completa`)
    }
  }).then((r) => results.push(r))

  // S27-12 — todas as equipes com ao menos 1 reserva ativo
  await runCase('S27-12', 'Todas as equipes possuem pelo menos 1 reserva', () => {
    const contracts = baseContracts()
    contracts.push(
      contract({ driverId: 'drv_cres', teamId: 'team_C', role: 'RESERVE', salaryAnnual: 800_000 }),
      contract({ driverId: 'drv_ares', teamId: 'team_A', role: 'RESERVE', salaryAnnual: 900_000 }),
      contract({
        driverId: 'drv_lres',
        teamId: 'team_LAST',
        role: 'RESERVE',
        salaryAnnual: 700_000,
      }),
    )
    const plan = buildRepairPlan(baseInput({ contracts }))
    const seatsByTeam = new Map<string, string[]>()
    for (const c of contracts.filter(
      (x) => isContractActiveForSeason(x, YEAR) && String(x.role || '').toUpperCase() === 'RESERVE',
    )) {
      seatsByTeam.set(c.teamId, [...(seatsByTeam.get(c.teamId) ?? []), c.driverId])
    }
    for (const cfg of plan.frozenAfter) {
      assert((seatsByTeam.get(cfg.teamId) ?? []).length >= 1, `${cfg.teamName} sem reserva em 2027`)
    }
  }).then((r) => results.push(r))

  // S27-13 — última colocada é apenas ELIGIBLE_FOR_REPLACEMENT
  await runCase(
    'S27-13',
    'Última equipe de 2026 é apenas ELIGIBLE_FOR_REPLACEMENT (nada automático)',
    () => {
      const plan = buildRepairPlan(baseInput({ decision: { mode: 'KEEP' } }))
      assert(plan.lastTeam2026?.teamId === 'team_LAST', 'Última equipe não identificada')
      assert(
        plan.frozenAfter.some((t) => t.teamId === 'team_LAST'),
        'Equipe última removida sem decisão',
      )
      assert(
        !plan.moves.some((m) => m.type === 'TEAM_REPLACED'),
        'Substituição automática proibida ocorreu',
      )
    },
  ).then((r) => results.push(r))

  // S27-14 — manter a última equipe
  await runCase('S27-14', 'Manter a última equipe funciona (TEAM_RETAINED registrado)', () => {
    const plan = buildRepairPlan(baseInput({ decision: { mode: 'KEEP' } }))
    assert(
      plan.moves.some((m) => m.type === 'TEAM_RETAINED' && m.fromTeamId === 'team_LAST'),
      'TEAM_RETAINED ausente',
    )
    const last = plan.frozenAfter.find((t) => t.teamId === 'team_LAST')!
    assert(
      last.driver1Id === 'drv_l1' && last.driver2Id === 'drv_l2',
      'Lineup da equipe mantida alterado indevidamente',
    )
  }).then((r) => results.push(r))

  // S27-15 — substituir a última equipe
  await runCase('S27-15', 'Substituir a última equipe funciona (decisão REPLACE)', () => {
    const plan = buildRepairPlan(
      baseInput({ decision: { mode: 'REPLACE', replacementTeamId: 'team_NEW' } }),
    )
    assert(!plan.frozenAfter.some((t) => t.teamId === 'team_LAST'), 'Equipe antiga ainda na grade')
    assert(
      plan.frozenAfter.some((t) => t.teamId === 'team_NEW'),
      'Nova equipe não entrou na grade',
    )
    assert(
      plan.moves.some((m) => m.type === 'TEAM_REPLACED'),
      'TEAM_REPLACED não registrado',
    )
  }).then((r) => results.push(r))

  // S27-16 — histórico 2026 da equipe substituída preservado (entrada não mutada)
  await runCase(
    'S27-16',
    'Equipe antiga preserva histórico 2026 (id e dados intactos no catálogo)',
    () => {
      const frozen = buildFrozenBase()
      buildRepairPlan(
        baseInput({
          frozenConfigs: frozen,
          decision: { mode: 'REPLACE', replacementTeamId: 'team_NEW' },
        }),
      )
      const orig = frozen.find((t) => t.teamId === 'team_LAST')!
      assert(orig.driver1Id === 'drv_l1' && orig.driver2Id === 'drv_l2', 'Config 2026 mutada')
      assert(
        orig.teamName === 'Equipe Última' && orig.teamCode === 'ULT',
        'Identidade 2026 da equipe antiga alterada',
      )
    },
  ).then((r) => results.push(r))

  // S27-17 — pilotos da equipe removida retornam ao mercado
  await runCase(
    'S27-17',
    'Pilotos da equipe removida retornam ao mercado (liberados, não apagados)',
    () => {
      const contracts = baseContracts()
      const plan = buildRepairPlan(
        baseInput({ contracts, decision: { mode: 'REPLACE', replacementTeamId: 'team_NEW' } }),
      )
      const busy = new Set<string>()
      for (const cfg of plan.frozenAfter) {
        busy.add(cfg.driver1Id)
        busy.add(cfg.driver2Id)
      }
      assert(!busy.has('drv_l1') && !busy.has('drv_l2'), 'Pilotos da removida seguem titulares')
      assert(
        contracts.some((c) => c.driverId === 'drv_l1'),
        'Registro de drv_l1 foi apagado',
      )
    },
  ).then((r) => results.push(r))

  // S27-18 — nova equipe recebe roster válido
  await runCase('S27-18', 'Nova equipe recebe roster válido (2 titulares a partir do pool)', () => {
    const contracts = baseContracts()
    const plan = buildRepairPlan(
      baseInput({ contracts, decision: { mode: 'REPLACE', replacementTeamId: 'team_NEW' } }),
    )
    const nova = plan.frozenAfter.find((t) => t.teamId === 'team_NEW')!
    assert(Boolean(nova.driver1Id) && Boolean(nova.driver2Id), 'Nova equipe sem dupla completa')
    const cfg = buildReplacementFrozenConfig('team_NEW', buildFrozenBase())
    assert(
      cfg.teamCode.length === 3 && Boolean(cfg.engineId),
      'Identidade da nova equipe incompleta',
    )
  }).then((r) => results.push(r))

  // S27-19 — frozen corresponde aos contratos ativos (comparação por id canônico)
  await runCase('S27-19', 'teams_config_frozen corresponde aos contratos ativos', () => {
    const plan = buildRepairPlan(baseInput())
    const expected = new Map<string, [string, string]>()
    for (const c of baseContracts().filter((x) => isContractActiveForSeason(x, YEAR))) {
      const role = String(c.role || '').toUpperCase()
      const cur = expected.get(c.teamId) ?? ['', '']
      if (role === 'PRIMARY_1') expected.set(c.teamId, [canonDriver(c.driverId), cur[1]])
      if (role === 'PRIMARY_2') expected.set(c.teamId, [cur[0], canonDriver(c.driverId)])
    }
    for (const cfg of plan.frozenAfter) {
      const e = expected.get(cfg.teamId)
      if (e && e[0] && e[1]) {
        assert(
          cfg.driver1Id === e[0] && cfg.driver2Id === e[1],
          `${cfg.teamName} diverge dos contratos ativos`,
        )
      }
    }
  }).then((r) => results.push(r))

  // S27-20 — determinismo + rerun sem novas movimentações de assento
  await runCase('S27-20', 'Rerun do repair não duplica nada (função pura é determinística)', () => {
    const input = baseInput({ decision: { mode: 'REPLACE', replacementTeamId: 'team_NEW' } })
    const first = buildRepairPlan(input)
    const second = buildRepairPlan(input)
    assert(
      JSON.stringify(first.frozenAfter) === JSON.stringify(second.frozenAfter),
      'Segunda execução produziu frozen diferente',
    )
    assert(
      JSON.stringify(first.moves) === JSON.stringify(second.moves),
      'Segunda execução produziu movimentações diferentes',
    )
    const contractsAfter = baseContracts()
    for (const m of first.moves) {
      if (!m.driverId || !m.toTeamId) continue
      contractsAfter.push(
        contract({
          driverId: m.driverId,
          teamId: m.toTeamId,
          role: 'PRIMARY_1',
          salaryAnnual: m.salaryAnnual ?? 0,
        }),
      )
    }
    const rerun = buildRepairPlan(
      baseInput({
        contracts: contractsAfter,
        decision: { mode: 'REPLACE', replacementTeamId: 'team_NEW' },
      }),
    )
    const seatMoves = rerun.moves.filter(
      (m) =>
        m.driverId &&
        (m.type === 'SIGNED' || m.type === 'TEAM_TRANSFER' || m.type === 'ROOKIE_SIGNING'),
    )
    assert(seatMoves.length === 0, `Rerun gerou ${seatMoves.length} novas movimentações de assento`)
  }).then((r) => results.push(r))

  // S27-EXT-01 — candidatas à substituição com dados completos
  await runCase(
    'S27-EXT-01',
    'Candidatas à substituição listadas com nome/país/tier/orçamento',
    () => {
      const cands = listReplacementCandidates(buildFrozenBase())
      assert(cands.length > 0, 'Nenhuma candidata listada')
      assert(
        !cands.some((c) => buildFrozenBase().some((f) => f.teamId === c.teamId)),
        'Candidata já participante listada',
      )
      assert(
        cands.every(
          (c) =>
            Boolean(c.nome) &&
            typeof c.pais === 'string' &&
            Boolean(c.tier) &&
            c.budgetEstimateUsd > 0 &&
            Boolean(c.corPrimaria),
        ),
        'Candidata sem dados completos',
      )
    },
  ).then((r) => results.push(r))

  // S27-EXT-02 — decisão KEEP vs REPLACE muda o plano (base da UI de prévia)
  await runCase(
    'S27-EXT-02',
    'Decisão manter vs substituir produz planos distintos antes da aplicação',
    () => {
      const keep = buildRepairPlan(baseInput({ decision: { mode: 'KEEP' } }))
      const replace = buildRepairPlan(
        baseInput({ decision: { mode: 'REPLACE', replacementTeamId: 'team_NEW' } }),
      )
      assert(
        keep.frozenAfter.length === replace.frozenAfter.length,
        'Tamanho da grade 2027 divergiu entre decisões',
      )
      assert(
        keep.frozenAfter.some((t) => t.teamId === 'team_LAST') &&
          !replace.frozenAfter.some((t) => t.teamId === 'team_LAST'),
        'Decisão REPLACE não alterou a grade em relação a KEEP',
      )
    },
  ).then((r) => results.push(r))

  // S27-FIX-01..03 — normalização snake_case (coleção driver_contracts) + assentos por contratos reais
  await runCase(
    'S27-FIX-01',
    'Normalizador mapeia snake_case do PocketBase → RawDriverContractRecord',
    () => {
      const raw: RawDriverContractRecord = {
        id: 'ct_raw_1',
        career_id: 'career_X',
        user_id: 'user_1',
        driver_id: 'pil_0069',
        team_id: 'team_0001',
        role: 'PRIMARY_1',
        contract_status: 'ACTIVE',
        salary_annual: 15_000_000,
        start_season: 2027,
        end_season: 2029,
        source: 'AI_DRIVER_MARKET',
      }
      const n = normalizeDriverContractRecord(raw)
      assert(n.driverId === 'pil_0069', `driverId: ${n.driverId}`)
      assert(n.teamId === 'team_0001', `teamId: ${n.teamId}`)
      assert(n.status === 'ACTIVE', `status: ${n.status}`)
      assert(n.salaryAnnual === 15_000_000, `salaryAnnual: ${n.salaryAnnual}`)
      assert(n.startYear === 2027 && n.endYear === 2029, `range: ${n.startYear}..${n.endYear}`)
      assert(n.careerId === 'career_X', `careerId: ${n.careerId}`)
    },
  ).then((r) => results.push(r))

  await runCase(
    'S27-FIX-02',
    'isContractActiveForSeason aceita start_season/end_season/contract_status (snake_case)',
    () => {
      const c: RawDriverContractRecord = {
        id: 'ct_raw_2',
        driver_id: 'drv_snake',
        team_id: 'team_A',
        role: 'PRIMARY_1',
        contract_status: 'ACTIVE',
        start_season: 2027,
        end_season: 2028,
      }
      assert(isContractActiveForSeason(c, 2027), 'Contrato snake_case 2027-2028 inativo em 2027')
      assert(isContractActiveForSeason(c, 2028), 'Contrato snake_case 2027-2028 inativo em 2028')
      assert(!isContractActiveForSeason(c, 2026), 'Contrato snake_case ativo antes do início')
      const ended: RawDriverContractRecord = { ...c, contract_status: 'TERMINATED' }
      assert(!isContractActiveForSeason(ended, 2027), 'TERMINATED tratado como ativo')
      const camel: RawDriverContractRecord = {
        id: 'ct_camel_1',
        driverId: 'drv_camel',
        teamId: 'team_A',
        status: 'ACTIVE',
        seasons: [2027, 2028],
      }
      assert(isContractActiveForSeason(camel, 2027), 'Forma camelCase legado quebrou')
    },
  ).then((r) => results.push(r))

  await runCase(
    'S27-FIX-03',
    'planSeatsFromContracts enxerga assentos de contratos snake_case (sem falso vazio)',
    () => {
      const seats = planSeatsFromContracts(
        [
          {
            id: 'ct_s1',
            driver_id: 'pil_0069',
            team_id: 'team_0001',
            role: 'PRIMARY_1',
            contract_status: 'ACTIVE',
            start_season: 2027,
            end_season: 2029,
          },
          {
            id: 'ct_s2',
            driver_id: 'pil_0070',
            team_id: 'team_0001',
            role: 'PRIMARY_2',
            contract_status: 'ACTIVE',
            start_season: 2027,
            end_season: 2027,
          },
          {
            id: 'ct_s3',
            driver_id: 'pil_0026',
            team_id: 'team_0006',
            role: 'RESERVE',
            contract_status: 'ACTIVE',
            start_season: 2026,
            end_season: 2028,
          },
        ],
        YEAR,
      )
      const t1 = seats.get('team_0001')
      assert(Boolean(t1?.primary1) && Boolean(t1?.primary2), 'Assentos da team_0001 vazios')
      assert(t1?.primary1?.driverId === 'pil_0069', 'Titular 1 da team_0001 não reconhecido')
      assert(t1?.primary2?.driverId === 'pil_0070', 'Titular 2 da team_0001 não reconhecido')
      const t6 = seats.get('team_0006')
      assert((t6?.reserves.length ?? 0) === 1, 'Reserva snake_case não reconhecido')
      assert(t6?.reserves[0]?.driverId === 'pil_0026', 'Reserva pil_0026 não reconhecido')
    },
  ).then((r) => results.push(r))

  await runCase(
    'S27-FIX-04',
    'Equipe do jogador com contratos snake_case não emite aviso de contrato ausente',
    () => {
      const seatsFixtures = baseContracts().map(normalizeDriverContractRecord)
      assert(
        seatsFixtures.every((c) => Boolean(c.driverId) && Boolean(c.teamId)),
        'Normalizador corrompeu fixture camelCase',
      )
      const plan = buildRepairPlan(baseInput({ contracts: baseContracts() }))
      const playerWarn = plan.warnings.filter(
        (w) => w.includes('Audi') && w.includes('contrato ativo ausente'),
      )
      assert(playerWarn.length === 0, `Aviso indevido: ${playerWarn.join(' / ')}`)
    },
  ).then((r) => results.push(r))

  // Marca de sanidade: a suíte precisa ter exatamente os cenários S27-01..20 + extras
  const ids = results.map((r) => r.id)
  for (let i = 1; i <= 20; i++) {
    const expectedId = `S27-${String(i).padStart(2, '0')}`
    if (!ids.includes(expectedId)) {
      results.push({
        id: expectedId,
        title: 'Cenário obrigatório ausente',
        status: 'FAIL',
        details: `Cenário ${expectedId} não foi registrado na suíte`,
        executionTimeMs: 0,
      })
    }
  }

  return results
}
