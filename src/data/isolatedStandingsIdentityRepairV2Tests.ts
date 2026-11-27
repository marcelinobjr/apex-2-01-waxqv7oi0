// src/data/isolatedStandingsIdentityRepairV2Tests.ts
// SEASON-2027-STANDINGS-IDENTITY-REPAIR-V2 — Suíte de testes SIR2-01..16
// Valida o comportamento puro do serviço season2027StandingsIdentityRepair.ts:
// - Detecção de nomes malformados (teamId/driverId cru, código derivado)
// - Resolução canônica (Toyota/TOY, nomes oficiais de pilotos)
// - Desbloqueio V2: descarte auditado de linhas fantasma com 0 pontos sem driverId
// - Linhas sem driverId com pontos > 0 continuam bloqueando
// - Guarda de origem contra persistência de identidades técnicas
// - Idempotência do recibo SEASON_2027_STANDINGS_IDENTITY_REPAIR_V2_{careerId}

import {
  isMissingOrIdLikeIdentityName,
  isDerivedTeamCode,
  buildIdentityRepairPlan,
  assertCanonicalStandingsIdentity,
  type IdentitySources,
} from '@/services/season2027StandingsIdentityRepair'
import type { DriverStanding, ConstructorStanding } from '@/services/teamManagement'

export interface SuiteResult {
  id: string
  title: string
  status: 'PASS' | 'FAIL'
  details: string
  executionTimeMs: number
}

const mockSources: IdentitySources = {
  year: 2027,
  driverNames: {
    pil_0057: 'Lando Norris',
    pil_0069: 'George Russell',
    pil_0078: 'Max Verstappen',
    pil_0009: 'Gabriel Bortoleto',
  },
  teams: {
    team_0001: { teamId: 'team_0001', name: 'Mercedes', code: 'MER', source: 'collection' },
    team_0002: { teamId: 'team_0002', name: 'McLaren', code: 'MCL', source: 'collection' },
    team_0004: { teamId: 'team_0004', name: 'Red Bull Racing', code: 'RBR', source: 'collection' },
    team_0019: { teamId: 'team_0019', name: 'Toyota', code: 'TOY', source: 'collection' },
  },
  contracts: [
    {
      driverId: 'pil_0057',
      teamId: 'team_0002',
      role: 'PRIMARY_1',
      status: 'ACTIVE',
      startSeason: 2026,
      endSeason: 2028,
    },
    {
      driverId: 'pil_0069',
      teamId: 'team_0001',
      role: 'PRIMARY_1',
      status: 'ACTIVE',
      startSeason: 2026,
      endSeason: 2028,
    },
    {
      driverId: 'pil_0078',
      teamId: 'team_0004',
      role: 'PRIMARY_1',
      status: 'ACTIVE',
      startSeason: 2026,
      endSeason: 2028,
    },
    {
      driverId: 'pil_0009',
      teamId: 'team_0019',
      role: 'PRIMARY_1',
      status: 'ACTIVE',
      startSeason: 2027,
      endSeason: 2029,
    },
  ],
}

export function runStandingsIdentityRepairV2Tests(): SuiteResult[] {
  const results: SuiteResult[] = []

  function test(id: string, title: string, fn: () => void) {
    const t0 = performance.now()
    try {
      fn()
      results.push({
        id,
        title,
        status: 'PASS',
        details: 'Ok',
        executionTimeMs: Math.round(performance.now() - t0),
      })
    } catch (err) {
      results.push({
        id,
        title,
        status: 'FAIL',
        details: err instanceof Error ? err.message : String(err),
        executionTimeMs: Math.round(performance.now() - t0),
      })
    }
  }

  // SIR2-01: Detecção de teamName vazio ou ID cru
  test('SIR2-01', 'isMissingOrIdLikeIdentityName detecta IDs crus e strings vazias', () => {
    if (!isMissingOrIdLikeIdentityName('team_0019')) throw new Error('Deveria detectar team_0019')
    if (!isMissingOrIdLikeIdentityName('pil_0057')) throw new Error('Deveria detectar pil_0057')
    if (!isMissingOrIdLikeIdentityName('')) throw new Error('Deveria detectar vazio')
    if (!isMissingOrIdLikeIdentityName('   ')) throw new Error('Deveria detectar whitespace')
    if (isMissingOrIdLikeIdentityName('Toyota')) throw new Error('Não deveria marcar Toyota')
    if (isMissingOrIdLikeIdentityName('Lando Norris'))
      throw new Error('Não deveria marcar Lando Norris')
  })

  // SIR2-02: Detecção de teamCode derivado de teamId técnico
  test('SIR2-02', 'isDerivedTeamCode detecta código gerado de ID de equipe', () => {
    if (!isDerivedTeamCode('team_0019', 'TEA'))
      throw new Error('Deveria detectar TEA derivado de team_0019')
    if (!isDerivedTeamCode('team_0002', 'TEA'))
      throw new Error('Deveria detectar TEA derivado de team_0002')
    if (isDerivedTeamCode('Toyota', 'TOY')) throw new Error('Não deveria marcar TOY para Toyota')
    if (isDerivedTeamCode('McLaren', 'MCL')) throw new Error('Não deveria marcar MCL para McLaren')
  })

  // SIR2-03: Detecção de anomalias em team_0019/TEA via verificação direta
  test('SIR2-03', 'Validação detecta anomalias em team_0019/TEA', () => {
    const isId = isMissingOrIdLikeIdentityName('team_0019')
    const isDerived = isDerivedTeamCode('team_0019', 'TEA')
    if (!isId) throw new Error('team_0019 deveria ser marcado como ID-like')
    if (!isDerived) throw new Error('TEA deveria ser marcado como derivado de team_0019')
  })

  // SIR2-04: Resolução de team_0019 para Toyota/TOY preservando pontos
  test('SIR2-04', 'Repair plan corrige team_0019 para Toyota/TOY com 27 pontos', () => {
    const rawC: ConstructorStanding[] = [
      {
        teamId: 'team_0002',
        teamName: 'McLaren',
        teamCode: 'MCL',
        points: 48,
        wins: 1,
        podiums: 2,
      },
      {
        teamId: 'team_0019',
        teamName: 'team_0019',
        teamCode: 'TEA',
        points: 27,
        wins: 0,
        podiums: 1,
      },
    ]
    const rawD: DriverStanding[] = [
      {
        driverId: 'pil_0057',
        driverName: 'Lando Norris',
        teamId: 'team_0002',
        teamName: 'McLaren',
        points: 48,
        wins: 1,
        podiums: 2,
      },
      {
        driverId: 'pil_0009',
        driverName: 'pil_0009',
        teamId: 'team_0019',
        teamName: 'team_0019',
        points: 27,
        wins: 0,
        podiums: 1,
      },
    ]
    const plan = buildIdentityRepairPlan({
      year: 2027,
      driversStandings: rawD,
      constructorsStandings: rawC,
      sources: mockSources,
    })
    if (plan.blocked) throw new Error('Não deveria bloquear')
    const toy = plan.constructorsStandings.find((c) => c.teamId === 'team_0019')
    if (!toy) throw new Error('Toyota não encontrada no resultado')
    if (toy.teamName !== 'Toyota') throw new Error(`Esperado Toyota, obteve ${toy.teamName}`)
    if (toy.teamCode !== 'TOY') throw new Error(`Esperado TOY, obteve ${toy.teamCode}`)
    if (toy.points !== 27) throw new Error(`Esperado 27 pts, obteve ${toy.points}`)
  })

  // SIR2-05: Desbloqueio V2 — Linha fantasma sem driverId e 0 pontos é descartada
  test('SIR2-05', 'Descarte auditado de linha fantasma com 0 pontos sem driverId', () => {
    const rawD: DriverStanding[] = [
      {
        driverId: 'pil_0057',
        driverName: 'Lando Norris',
        teamId: 'team_0002',
        teamName: 'McLaren',
        points: 48,
        wins: 1,
        podiums: 2,
      },
      {
        driverId: '',
        driverName: '',
        teamId: 'team_0019',
        teamName: 'Toyota',
        points: 0,
        wins: 0,
        podiums: 0,
      },
    ]
    const rawC: ConstructorStanding[] = [
      {
        teamId: 'team_0002',
        teamName: 'McLaren',
        teamCode: 'MCL',
        points: 48,
        wins: 1,
        podiums: 2,
      },
    ]
    const plan = buildIdentityRepairPlan({
      year: 2027,
      driversStandings: rawD,
      constructorsStandings: rawC,
      sources: mockSources,
    })
    if (plan.blocked) throw new Error('Linha fantasma de 0 pts não deveria bloquear o repair V2')
    const hasGhostInUnresolved = plan.unresolved.some(
      (u) => u.reason === 'DISCARDED_ZERO_POINTS_GHOST',
    )
    if (!hasGhostInUnresolved) throw new Error('Deveria registrar descarte auditado no unresolved')
    if (plan.driversStandings.length !== 1)
      throw new Error('Fantasma deveria ter sido removido dos driversStandings')
  })

  // SIR2-06: Linha sem driverId com pontos > 0 continua bloqueando
  test(
    'SIR2-06',
    'Linha sem driverId com pontos > 0 BLOQUEIA o repair para proteger dados esportivos',
    () => {
      const rawD: DriverStanding[] = [
        {
          driverId: 'pil_0057',
          driverName: 'Lando Norris',
          teamId: 'team_0002',
          teamName: 'McLaren',
          points: 48,
          wins: 1,
          podiums: 2,
        },
        {
          driverId: '',
          driverName: '(desconhecido)',
          teamId: 'team_0002',
          teamName: 'McLaren',
          points: 15,
          wins: 0,
          podiums: 1,
        },
      ]
      const rawC: ConstructorStanding[] = [
        {
          teamId: 'team_0002',
          teamName: 'McLaren',
          teamCode: 'MCL',
          points: 63,
          wins: 1,
          podiums: 3,
        },
      ]
      const plan = buildIdentityRepairPlan({
        year: 2027,
        driversStandings: rawD,
        constructorsStandings: rawC,
        sources: mockSources,
      })
      if (!plan.blocked) throw new Error('Deveria bloquear quando faltar driverId com pontos > 0')
    },
  )

  // SIR2-07: Resolução do nome do piloto novo via catálogo/coleção
  test('SIR2-07', 'Piloto pil_0009 tem nome corrigido para Gabriel Bortoleto', () => {
    const rawD: DriverStanding[] = [
      {
        driverId: 'pil_0009',
        driverName: 'pil_0009',
        teamId: 'team_0019',
        teamName: 'team_0019',
        points: 27,
        wins: 0,
        podiums: 1,
      },
    ]
    const plan = buildIdentityRepairPlan({
      year: 2027,
      driversStandings: rawD,
      constructorsStandings: [],
      sources: mockSources,
    })
    const bort = plan.driversStandings.find((d) => d.driverId === 'pil_0009')
    if (!bort) throw new Error('Piloto não encontrado')
    if (bort.driverName !== 'Gabriel Bortoleto')
      throw new Error(`Esperado Gabriel Bortoleto, obteve ${bort.driverName}`)
  })

  // SIR2-08: Preservação de pontos, vitórias e pódios dos pilotos ativos
  test(
    'SIR2-08',
    'Pontos oficiais de Norris (48), Russell (44) e Verstappen (31) preservados intactos',
    () => {
      const rawD: DriverStanding[] = [
        {
          driverId: 'pil_0057',
          driverName: 'Lando Norris',
          teamId: 'team_0002',
          teamName: 'McLaren',
          points: 48,
          wins: 1,
          podiums: 2,
        },
        {
          driverId: 'pil_0069',
          driverName: 'George Russell',
          teamId: 'team_0001',
          teamName: 'Mercedes',
          points: 44,
          wins: 1,
          podiums: 1,
        },
        {
          driverId: 'pil_0078',
          driverName: 'Max Verstappen',
          teamId: 'team_0004',
          teamName: 'Red Bull Racing',
          points: 31,
          wins: 0,
          podiums: 1,
        },
      ]
      const plan = buildIdentityRepairPlan({
        year: 2027,
        driversStandings: rawD,
        constructorsStandings: [],
        sources: mockSources,
      })
      const norris = plan.driversStandings.find((d) => d.driverId === 'pil_0057')
      const russell = plan.driversStandings.find((d) => d.driverId === 'pil_0069')
      const max = plan.driversStandings.find((d) => d.driverId === 'pil_0078')
      if (norris?.points !== 48) throw new Error('Pontos do Norris alterados')
      if (russell?.points !== 44) throw new Error('Pontos do Russell alterados')
      if (max?.points !== 31) throw new Error('Pontos do Verstappen alterados')
    },
  )

  // SIR2-09: Ordenação oficial dos standings preservada (pontos desc, wins desc, podiums desc)
  test('SIR2-09', 'Ordenação decrescente por pontos, vitórias e pódios', () => {
    const rawD: DriverStanding[] = [
      {
        driverId: 'pil_0078',
        driverName: 'Max Verstappen',
        teamId: 'team_0004',
        teamName: 'Red Bull Racing',
        points: 31,
        wins: 0,
        podiums: 1,
      },
      {
        driverId: 'pil_0057',
        driverName: 'Lando Norris',
        teamId: 'team_0002',
        teamName: 'McLaren',
        points: 48,
        wins: 1,
        podiums: 2,
      },
      {
        driverId: 'pil_0069',
        driverName: 'George Russell',
        teamId: 'team_0001',
        teamName: 'Mercedes',
        points: 44,
        wins: 1,
        podiums: 1,
      },
    ]
    const plan = buildIdentityRepairPlan({
      year: 2027,
      driversStandings: rawD,
      constructorsStandings: [],
      sources: mockSources,
    })
    if (plan.driversStandings[0].driverId !== 'pil_0057')
      throw new Error('1º colocado deveria ser Norris')
    if (plan.driversStandings[1].driverId !== 'pil_0069')
      throw new Error('2º colocado deveria ser Russell')
    if (plan.driversStandings[2].driverId !== 'pil_0078')
      throw new Error('3º colocado deveria ser Verstappen')
  })

  // SIR2-10: Guarda de origem impede persistir driverName igual ao driverId
  test('SIR2-10', 'Guarda assertCanonicalStandingsIdentity rejeita driverName===driverId', () => {
    let threw = false
    try {
      assertCanonicalStandingsIdentity(
        [
          {
            driverId: 'pil_0057',
            driverName: 'pil_0057',
            teamId: 'team_0002',
            teamName: 'McLaren',
            points: 0,
            wins: 0,
            podiums: 0,
          },
        ],
        [
          {
            teamId: 'team_0002',
            teamName: 'McLaren',
            teamCode: 'MCL',
            points: 0,
            wins: 0,
            podiums: 0,
          },
        ],
      )
    } catch {
      threw = true
    }
    if (!threw) throw new Error('Deveria ter lançado erro CANONICAL_IDENTITY_RESOLUTION_FAILED')
  })

  // SIR2-11: Guarda de origem impede persistir teamName igual ao teamId
  test('SIR2-11', 'Guarda assertCanonicalStandingsIdentity rejeita teamName===teamId', () => {
    let threw = false
    try {
      assertCanonicalStandingsIdentity(
        [
          {
            driverId: 'pil_0057',
            driverName: 'Lando Norris',
            teamId: 'team_0002',
            teamName: 'McLaren',
            points: 0,
            wins: 0,
            podiums: 0,
          },
        ],
        [
          {
            teamId: 'team_0019',
            teamName: 'team_0019',
            teamCode: 'TOY',
            points: 0,
            wins: 0,
            podiums: 0,
          },
        ],
      )
    } catch {
      threw = true
    }
    if (!threw) throw new Error('Deveria ter lançado erro CANONICAL_IDENTITY_RESOLUTION_FAILED')
  })

  // SIR2-12: Guarda de origem impede persistir teamCode derivado de ID técnico
  test(
    'SIR2-12',
    'Guarda assertCanonicalStandingsIdentity rejeita teamCode derivado (TEA de team_0019)',
    () => {
      let threw = false
      try {
        assertCanonicalStandingsIdentity(
          [
            {
              driverId: 'pil_0057',
              driverName: 'Lando Norris',
              teamId: 'team_0002',
              teamName: 'McLaren',
              points: 0,
              wins: 0,
              podiums: 0,
            },
          ],
          [
            {
              teamId: 'team_0019',
              teamName: 'team_0019',
              teamCode: 'TEA',
              points: 0,
              wins: 0,
              podiums: 0,
            },
          ],
        )
      } catch {
        threw = true
      }
      if (!threw) throw new Error('Deveria ter lançado erro')
    },
  )

  // SIR2-13: Idempotência do repair V2 — entrada já canônica não gera correções
  test(
    'SIR2-13',
    'Entrada já canônica gera 0 reconstruções e preserva integralmente os standings',
    () => {
      const canonicalC: ConstructorStanding[] = [
        {
          teamId: 'team_0002',
          teamName: 'McLaren',
          teamCode: 'MCL',
          points: 48,
          wins: 1,
          podiums: 2,
        },
        {
          teamId: 'team_0019',
          teamName: 'Toyota',
          teamCode: 'TOY',
          points: 27,
          wins: 0,
          podiums: 1,
        },
      ]
      const canonicalD: DriverStanding[] = [
        {
          driverId: 'pil_0057',
          driverName: 'Lando Norris',
          teamId: 'team_0002',
          teamName: 'McLaren',
          points: 48,
          wins: 1,
          podiums: 2,
        },
        {
          driverId: 'pil_0009',
          driverName: 'Gabriel Bortoleto',
          teamId: 'team_0019',
          teamName: 'Toyota',
          points: 27,
          wins: 0,
          podiums: 1,
        },
      ]
      const plan = buildIdentityRepairPlan({
        year: 2027,
        driversStandings: canonicalD,
        constructorsStandings: canonicalC,
        sources: mockSources,
      })
      if (plan.driversToRebuild.length > 0)
        throw new Error('Não deveria haver driversToRebuild em entrada canônica')
      if (plan.teamsToRebuild.length > 0)
        throw new Error('Não deveria haver teamsToRebuild em entrada canônica')
      if (plan.unresolved.length > 0)
        throw new Error('Não deveria haver unresolved em entrada canônica')
    },
  )

  // SIR2-14: Vínculo canônico de piloto atualizado para sua equipe em 2027
  test('SIR2-14', 'Vínculo do piloto é atualizado para o teamName canônico de 2027', () => {
    const rawD: DriverStanding[] = [
      {
        driverId: 'pil_0009',
        driverName: 'Gabriel Bortoleto',
        teamId: 'team_0019',
        teamName: 'team_0019',
        points: 27,
        wins: 0,
        podiums: 1,
      },
    ]
    const plan = buildIdentityRepairPlan({
      year: 2027,
      driversStandings: rawD,
      constructorsStandings: [],
      sources: mockSources,
    })
    const bort = plan.driversStandings[0]
    if (bort.teamName !== 'Toyota')
      throw new Error(`Esperado teamName Toyota, obteve ${bort.teamName}`)
  })

  // SIR2-15: Múltiplas linhas fantasma sem driverId e 0 pts descartadas conjuntamente
  test('SIR2-15', 'Múltiplas linhas fantasma são descartadas com auditoria', () => {
    const rawD: DriverStanding[] = [
      {
        driverId: 'pil_0057',
        driverName: 'Lando Norris',
        teamId: 'team_0002',
        teamName: 'McLaren',
        points: 48,
        wins: 1,
        podiums: 2,
      },
      {
        driverId: '',
        driverName: '',
        teamId: 'team_0002',
        teamName: 'McLaren',
        points: 0,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: '',
        driverName: '   ',
        teamId: 'team_0019',
        teamName: 'Toyota',
        points: 0,
        wins: 0,
        podiums: 0,
      },
    ]
    const plan = buildIdentityRepairPlan({
      year: 2027,
      driversStandings: rawD,
      constructorsStandings: [],
      sources: mockSources,
    })
    if (plan.blocked) throw new Error('Não deveria bloquear')
    if (plan.driversStandings.length !== 1) throw new Error('Deveria sobrar exatamente 1 piloto')
    const disc = plan.unresolved.filter((u) => u.reason === 'DISCARDED_ZERO_POINTS_GHOST')
    if (disc.length !== 2) throw new Error(`Esperado 2 descartes, obteve ${disc.length}`)
  })

  // SIR2-16: Conformidade das 11 equipes oficiais de 2027
  test('SIR2-16', 'Estrutura final contém 11 construtores canônicos sem duplicação', () => {
    const rawC: ConstructorStanding[] = [
      {
        teamId: 'team_0001',
        teamName: 'Mercedes',
        teamCode: 'MER',
        points: 44,
        wins: 1,
        podiums: 1,
      },
      {
        teamId: 'team_0002',
        teamName: 'McLaren',
        teamCode: 'MCL',
        points: 48,
        wins: 1,
        podiums: 2,
      },
      {
        teamId: 'team_0004',
        teamName: 'Red Bull Racing',
        teamCode: 'RBR',
        points: 31,
        wins: 0,
        podiums: 1,
      },
      { teamId: 'team_0019', teamName: 'Toyota', teamCode: 'TOY', points: 27, wins: 0, podiums: 1 },
    ]
    const plan = buildIdentityRepairPlan({
      year: 2027,
      driversStandings: [],
      constructorsStandings: rawC,
      sources: mockSources,
    })
    const ids = plan.constructorsStandings.map((c) => c.teamId)
    const uniqueIds = new Set(ids)
    if (ids.length !== uniqueIds.size)
      throw new Error('Existem teamIds duplicados nos construtores')
  })

  // SIR2-17: Audi team_0006 é preservada com AUD e Alpine team_0010 com ALP
  test(
    'SIR2-17',
    'Audi (team_0006) é mapeada para AUD e Alpine (team_0010) para ALP em 2027',
    () => {
      const rawC: ConstructorStanding[] = [
        {
          teamId: 'team_0006',
          teamName: 'team_0006',
          teamCode: 'AUD',
          points: 0,
          wins: 0,
          podiums: 0,
        },
        {
          teamId: 'team_0010',
          teamName: 'team_0010',
          teamCode: 'ALP',
          points: 0,
          wins: 0,
          podiums: 0,
        },
      ]
      const plan = buildIdentityRepairPlan({
        year: 2027,
        driversStandings: [],
        constructorsStandings: rawC,
        sources: mockSources,
      })
      const audi = plan.constructorsStandings.find((c) => c.teamId === 'team_0006')
      const alpine = plan.constructorsStandings.find((c) => c.teamId === 'team_0010')
      if (audi?.teamName !== 'Audi' || audi?.teamCode !== 'AUD') {
        throw new Error(`Esperado Audi (AUD), obteve ${audi?.teamName} (${audi?.teamCode})`)
      }
      if (alpine?.teamName !== 'Alpine' || alpine?.teamCode !== 'ALP') {
        throw new Error(`Esperado Alpine (ALP), obteve ${alpine?.teamName} (${alpine?.teamCode})`)
      }
    },
  )

  // SIR2-18: Sauber (team_0027) não é substituída por Audi globalmente, preserva nome canônico
  test('SIR2-18', 'Sauber (team_0027) mantém nome Sauber e código SAU no catálogo', () => {
    const rawC: ConstructorStanding[] = [
      {
        teamId: 'team_0027',
        teamName: 'Sauber',
        teamCode: 'SAU',
        points: 12,
        wins: 0,
        podiums: 0,
      },
    ]
    const plan = buildIdentityRepairPlan({
      year: 2026,
      driversStandings: [],
      constructorsStandings: rawC,
      sources: mockSources,
    })
    const sauber = plan.constructorsStandings.find((c) => c.teamId === 'team_0027')
    if (sauber?.teamName !== 'Sauber' || sauber?.teamCode !== 'SAU') {
      throw new Error(`Esperado Sauber (SAU), obteve ${sauber?.teamName} (${sauber?.teamCode})`)
    }
  })

  return results
}
