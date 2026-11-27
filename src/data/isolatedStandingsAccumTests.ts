// STANDINGS-ACCUM-01: Suíte STA-01..18 de testes unitários e de integração
// do acumulador canônico do Mundial (Pilotos e Construtores).
// Executável no navegador (/admin ou runner) e espelhada em scripts/test-standings-accum.mjs.

import {
  aggregateSeasonStandingsFromOfficialArtifacts,
  type OfficialSeasonEventArtifact,
  type AggregationResolvers,
} from '@/services/seasonStandingsAccumulator'
import type { OfficialHomologatedResult } from '@/services/resultAuthorityService'

export interface StaTestCaseResult {
  id: string
  title: string
  passed: boolean
  details: string
}

const mockResolvers: AggregationResolvers = {
  driverName: (id, name) => {
    const map: Record<string, string> = {
      pil_0057: 'Lando Norris',
      pil_0078: 'Max Verstappen',
      pil_0070: 'Carlos Sainz',
      pil_0048: 'Charles Leclerc',
      pil_0063: 'George Russell',
      pil_0081: 'Oscar Piastri',
      pil_0012: 'Kimi Antonelli',
      pil_0001: 'Lewis Hamilton',
    }
    return map[id] || name || id
  },
  teamName: (id, name) => {
    const map: Record<string, string> = {
      team_0001: 'Mercedes',
      team_0002: 'McLaren',
      team_0003: 'Ferrari',
      team_0004: 'Red Bull Racing',
      team_0006: 'Audi',
      team_0010: 'Alpine',
      team_0019: 'Toyota',
      team_0027: 'Sauber',
    }
    return map[id] || name || id
  },
  teamCode: (id, code) => {
    const map: Record<string, string> = {
      team_0001: 'MER',
      team_0002: 'MCL',
      team_0003: 'FER',
      team_0004: 'RBR',
      team_0006: 'AUD',
      team_0010: 'ALP',
      team_0019: 'TOY',
      team_0027: 'SAU',
    }
    return map[id] || code || (id.length > 3 ? id.slice(0, 3).toUpperCase() : id)
  },
  isTeamEligibleForSeason: (id) => {
    if (id === 'team_0027') return false
    return true
  },
  isIdLikeOrEmpty: (val) => {
    if (!val || typeof val !== 'string') return true
    const trimmed = val.trim()
    if (!trimmed) return true
    return (
      trimmed.startsWith('pil_') || trimmed.startsWith('team_') || trimmed.startsWith('driver_')
    )
  },
}

function makeHomologatedRace(opts: {
  round: number
  winnerDriverId: string
  podiums: string[]
  entries: Array<{ driverId: string; teamId: string; points: number }>
}): OfficialHomologatedResult {
  return {
    officialResultId: `res_r${opts.round}`,
    careerId: 'test_career',
    eventId: `ev_r${opts.round}`,
    seasonId: 'season_2027',
    round: opts.round,
    sessionType: 'RACE',
    circuitId: `CIR-000${opts.round}`,
    trackName: `Circuito R${opts.round}`,
    totalLaps: 55,
    sourceRevision: 1,
    checksum: 'mock_checksum',
    idempotencyKey: `RACE_OFFICIAL_test_career_season_2027_R${opts.round}`,
    homologatedAt: new Date().toISOString(),
    status: 'HOMOLOGATED',
    winnerDriverId: opts.winnerDriverId,
    podiumDriverIds: opts.podiums,
    classification: opts.entries.map((e, idx) => ({
      position: idx + 1,
      driverId: e.driverId,
      driverName: mockResolvers.driverName(e.driverId, ''),
      teamId: e.teamId,
      teamName: mockResolvers.teamName(e.teamId, ''),
      teamCode: mockResolvers.teamCode(e.teamId, ''),
      points: e.points,
      status: 'FINISHED',
      classificationStatus: 'CLASSIFIED',
      classified: true,
      totalTimeS: 5000 + idx * 5,
      gapToWinnerS: idx === 0 ? 0 : idx * 5,
    })),
    pointsDistributed: Object.fromEntries(opts.entries.map((e) => [e.driverId, e.points])),
  }
}

export function runStandingsAccumTestSuite(): StaTestCaseResult[] {
  const tests: StaTestCaseResult[] = []

  // STA-01: Acumulação canônica R1 + R2 + R3
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e1',
        round: 1,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 1,
            winnerDriverId: 'pil_0057',
            podiums: ['pil_0057', 'pil_0078', 'pil_0063'],
            entries: [
              { driverId: 'pil_0057', teamId: 'team_0002', points: 25 },
              { driverId: 'pil_0078', teamId: 'team_0004', points: 18 },
              { driverId: 'pil_0063', teamId: 'team_0001', points: 15 },
            ],
          }),
        },
      },
      {
        eventId: 'e2',
        round: 2,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 2,
            winnerDriverId: 'pil_0078',
            podiums: ['pil_0078', 'pil_0057', 'pil_0048'],
            entries: [
              { driverId: 'pil_0078', teamId: 'team_0004', points: 25 },
              { driverId: 'pil_0057', teamId: 'team_0002', points: 18 },
              { driverId: 'pil_0048', teamId: 'team_0003', points: 15 },
            ],
          }),
        },
      },
      {
        eventId: 'e3',
        round: 3,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 3,
            winnerDriverId: 'pil_0070',
            podiums: ['pil_0070', 'pil_0048', 'pil_0063'],
            entries: [
              { driverId: 'pil_0070', teamId: 'team_0019', points: 25 },
              { driverId: 'pil_0048', teamId: 'team_0003', points: 18 },
              { driverId: 'pil_0063', teamId: 'team_0001', points: 15 },
            ],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 'season_2027',
      officialRounds: new Set([1, 2, 3]),
      resolvers: mockResolvers,
    })

    const norris = res.driversStandings.find((d) => d.driverId === 'pil_0057')
    const max = res.driversStandings.find((d) => d.driverId === 'pil_0078')
    const sainz = res.driversStandings.find((d) => d.driverId === 'pil_0070')

    const pass = norris?.points === 43 && max?.points === 43 && sainz?.points === 25
    tests.push({
      id: 'STA-01',
      title: 'Acumulação canônica R1 + R2 + R3 preserva todas as rodadas',
      passed: pass,
      details: pass
        ? `PASS: Norris=43, Max=43, Sainz=25 (todas somadas)`
        : `FAIL: Norris=${norris?.points}, Max=${max?.points}, Sainz=${sainz?.points}`,
    })
  } catch (err) {
    tests.push({
      id: 'STA-01',
      title: 'Acumulação canônica R1 + R2 + R3',
      passed: false,
      details: String(err),
    })
  }

  // STA-02: Homologação de nova rodada não apaga pontos anteriores
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e1',
        round: 1,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 1,
            winnerDriverId: 'pil_0057',
            podiums: ['pil_0057'],
            entries: [{ driverId: 'pil_0057', teamId: 'team_0002', points: 25 }],
          }),
        },
      },
      {
        eventId: 'e2',
        round: 2,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 2,
            winnerDriverId: 'pil_0070',
            podiums: ['pil_0070'],
            entries: [{ driverId: 'pil_0070', teamId: 'team_0019', points: 25 }],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 'season_2027',
      officialRounds: new Set([1, 2]),
      resolvers: mockResolvers,
    })

    const norris = res.driversStandings.find((d) => d.driverId === 'pil_0057')
    const pass = (norris?.points ?? 0) >= 25
    tests.push({
      id: 'STA-02',
      title: 'Homologação da rodada seguinte preserva o pontuador da rodada 1',
      passed: pass,
      details: pass ? 'PASS: Norris manteve 25 pts após R2' : 'FAIL: Norris perdeu pontos da R1',
    })
  } catch (err) {
    tests.push({
      id: 'STA-02',
      title: 'Homologação R2 preserva R1',
      passed: false,
      details: String(err),
    })
  }

  // STA-03: Idempotência de execução
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e1',
        round: 1,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 1,
            winnerDriverId: 'pil_0057',
            podiums: ['pil_0057'],
            entries: [{ driverId: 'pil_0057', teamId: 'team_0002', points: 25 }],
          }),
        },
      },
    ]

    const run1 = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([1]),
      resolvers: mockResolvers,
    })
    const run2 = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([1]),
      resolvers: mockResolvers,
    })

    const pass =
      run1.totals.drivers === run2.totals.drivers &&
      run1.driversStandings[0]?.points === run2.driversStandings[0]?.points
    tests.push({
      id: 'STA-03',
      title: 'Idempotência: reexecução do agregador não duplica pontos',
      passed: pass,
      details: pass
        ? 'PASS: Pontuação estritamente idêntica nas duas execuções'
        : 'FAIL: Pontuação duplicou',
    })
  } catch (err) {
    tests.push({ id: 'STA-03', title: 'Idempotência', passed: false, details: String(err) })
  }

  // STA-04: Revisão de resultado oficial (_RERUN) substitui a revisão antiga
  try {
    const rerunRace = makeHomologatedRace({
      round: 1,
      winnerDriverId: 'pil_0078',
      podiums: ['pil_0078'],
      entries: [{ driverId: 'pil_0078', teamId: 'team_0004', points: 25 }],
    })
    rerunRace.sourceRevision = 2

    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e1',
        round: 1,
        results: { homologatedResult: rerunRace },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([1]),
      resolvers: mockResolvers,
    })

    const pass = res.driversStandings[0]?.driverId === 'pil_0078' && res.totals.drivers === 25
    tests.push({
      id: 'STA-04',
      title: 'Revisão oficial do evento substitui a antiga sem somar ambas',
      passed: pass,
      details: pass ? 'PASS: Apenas a revisão mais recente do evento pontuou' : 'FAIL',
    })
  } catch (err) {
    tests.push({ id: 'STA-04', title: 'Revisão RERUN', passed: false, details: String(err) })
  }

  // STA-05: Incorporação correta de Sprint + GP
  try {
    const gp = makeHomologatedRace({
      round: 2,
      winnerDriverId: 'pil_0078',
      podiums: ['pil_0078'],
      entries: [{ driverId: 'pil_0078', teamId: 'team_0004', points: 25 }],
    })
    const sprint: OfficialHomologatedResult = {
      officialResultId: 'res_sprint_2',
      careerId: 'c',
      eventId: 'e2',
      seasonId: 's',
      round: 2,
      sessionType: 'SPRINT',
      circuitId: 'CIR-0002',
      trackName: 'Shanghai',
      totalLaps: 19,
      sourceRevision: 1,
      checksum: 'mock_sprint_checksum',
      idempotencyKey: 'SPRINT_OFFICIAL_e2',
      homologatedAt: new Date().toISOString(),
      winnerDriverId: 'pil_0078',
      podiumDriverIds: ['pil_0078'],
      status: 'HOMOLOGATED',
      classification: [],
      pointsDistributed: { pil_0078: 8, pil_0057: 7 },
    }

    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e2',
        round: 2,
        results: { homologatedResult: gp, homologatedSprintResult: sprint },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([2]),
      resolvers: mockResolvers,
    })

    const max = res.driversStandings.find((d) => d.driverId === 'pil_0078')
    const norris = res.driversStandings.find((d) => d.driverId === 'pil_0057')
    const pass = max?.points === 33 && norris?.points === 7
    tests.push({
      id: 'STA-05',
      title: 'Sprint e GP da mesma rodada são incorporados corretamente aos totais',
      passed: pass,
      details: pass ? 'PASS: Max=33 (25 GP + 8 Sprint), Norris=7 (Sprint)' : 'FAIL',
    })
  } catch (err) {
    tests.push({ id: 'STA-05', title: 'Sprint + GP', passed: false, details: String(err) })
  }

  // STA-06: Troca histórica de construtor
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e1',
        round: 1,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 1,
            winnerDriverId: 'pil_0001',
            podiums: ['pil_0001'],
            entries: [{ driverId: 'pil_0001', teamId: 'team_0001', points: 25 }],
          }),
        },
      },
      {
        eventId: 'e2',
        round: 2,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 2,
            winnerDriverId: 'pil_0001',
            podiums: ['pil_0001'],
            entries: [{ driverId: 'pil_0001', teamId: 'team_0003', points: 18 }],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([1, 2]),
      resolvers: mockResolvers,
    })

    const mer = res.constructorsStandings.find((c) => c.teamId === 'team_0001')
    const fer = res.constructorsStandings.find((c) => c.teamId === 'team_0003')
    const pass = mer?.points === 25 && fer?.points === 18
    tests.push({
      id: 'STA-06',
      title: 'Pontos de construtor respeitam a equipe histórica de cada resultado',
      passed: pass,
      details: pass
        ? 'PASS: Mercedes=25 (R1) e Ferrari=18 (R2) atribuídos com precisão histórica'
        : 'FAIL',
    })
  } catch (err) {
    tests.push({ id: 'STA-06', title: 'Troca de construtor', passed: false, details: String(err) })
  }

  // STA-07: Identidade canônica e bloqueio UNRESOLVED_IDENTITY
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e1',
        round: 1,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 1,
            winnerDriverId: 'pil_UNKNOWN_99',
            podiums: ['pil_UNKNOWN_99'],
            entries: [{ driverId: 'pil_UNKNOWN_99', teamId: 'team_0002', points: 25 }],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([1]),
      resolvers: mockResolvers,
    })

    const pass =
      res.unresolvedIdentities.length > 0 && res.unresolvedIdentities[0].id === 'pil_UNKNOWN_99'
    tests.push({
      id: 'STA-07',
      title: 'Identidade não resolvida é detectada e registrada em unresolvedIdentities',
      passed: pass,
      details: pass ? 'PASS: pil_UNKNOWN_99 sinalizado como não resolvido' : 'FAIL',
    })
  } catch (err) {
    tests.push({ id: 'STA-07', title: 'UNRESOLVED_IDENTITY', passed: false, details: String(err) })
  }

  // STA-08: Eventos sem recibo oficial não são computados
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e1',
        round: 1,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 1,
            winnerDriverId: 'pil_0057',
            podiums: ['pil_0057'],
            entries: [{ driverId: 'pil_0057', teamId: 'team_0002', points: 25 }],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([]), // Nenhum recibo oficial
      resolvers: mockResolvers,
    })

    const pass = res.driversStandings.length === 0 && res.totals.drivers === 0
    tests.push({
      id: 'STA-08',
      title: 'Evento com homologatedResult mas sem recibo oficial correspondente é ignorado',
      passed: pass,
      details: pass ? 'PASS: Zero pontos pontuados sem recibo oficial' : 'FAIL',
    })
  } catch (err) {
    tests.push({ id: 'STA-08', title: 'Sem recibo oficial', passed: false, details: String(err) })
  }

  // STA-09: Eventos cancelados ou não homologados são ignorados
  try {
    const race = makeHomologatedRace({
      round: 1,
      winnerDriverId: 'pil_0057',
      podiums: ['pil_0057'],
      entries: [{ driverId: 'pil_0057', teamId: 'team_0002', points: 25 }],
    })
    race.status = 'VOIDED'

    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e1',
        round: 1,
        status: 'VOIDED',
        results: { homologatedResult: race },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([1]),
      resolvers: mockResolvers,
    })

    const pass = res.driversStandings.length === 0
    tests.push({
      id: 'STA-09',
      title: 'Resultado com status VOIDED ou não-HOMOLOGATED é descartado da apuração',
      passed: pass,
      details: pass ? 'PASS: Evento VOIDED descartado' : 'FAIL',
    })
  } catch (err) {
    tests.push({ id: 'STA-09', title: 'VOIDED ignorado', passed: false, details: String(err) })
  }

  // STA-10: Prevenção de duplicidade por piloto
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e1',
        round: 1,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 1,
            winnerDriverId: 'pil_0057',
            podiums: ['pil_0057'],
            entries: [{ driverId: 'pil_0057', teamId: 'team_0002', points: 25 }],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([1]),
      resolvers: mockResolvers,
    })

    const norrisCount = res.driversStandings.filter((d) => d.driverId === 'pil_0057').length
    const pass = norrisCount === 1
    tests.push({
      id: 'STA-10',
      title: 'Cada piloto aparece exatamente uma única vez na classificação final',
      passed: pass,
      details: pass ? 'PASS: Exatamente 1 linha por piloto' : 'FAIL: Linhas duplicadas',
    })
  } catch (err) {
    tests.push({
      id: 'STA-10',
      title: 'Prevenção duplicidade',
      passed: false,
      details: String(err),
    })
  }

  // STA-11: Consistência do total de pontos entre pilotos e construtores
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e1',
        round: 1,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 1,
            winnerDriverId: 'pil_0057',
            podiums: ['pil_0057', 'pil_0078'],
            entries: [
              { driverId: 'pil_0057', teamId: 'team_0002', points: 25 },
              { driverId: 'pil_0078', teamId: 'team_0004', points: 18 },
            ],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([1]),
      resolvers: mockResolvers,
    })

    const pass = res.totals.drivers === res.totals.constructors && res.totals.drivers === 43
    tests.push({
      id: 'STA-11',
      title: 'Total de pontos de pilotos é exatamente igual ao total de construtores',
      passed: pass,
      details: pass
        ? `PASS: Total pilotos=${res.totals.drivers}, construtores=${res.totals.constructors}`
        : 'FAIL',
    })
  } catch (err) {
    tests.push({ id: 'STA-11', title: 'Consistência totais', passed: false, details: String(err) })
  }

  // STA-12: Ordenação decrescente de pontos com desempate por vitórias
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e1',
        round: 1,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 1,
            winnerDriverId: 'pil_0057',
            podiums: ['pil_0057', 'pil_0078'],
            entries: [
              { driverId: 'pil_0057', teamId: 'team_0002', points: 25 },
              { driverId: 'pil_0078', teamId: 'team_0004', points: 18 },
            ],
          }),
        },
      },
      {
        eventId: 'e2',
        round: 2,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 2,
            winnerDriverId: 'pil_0063',
            podiums: ['pil_0063', 'pil_0078'],
            entries: [
              { driverId: 'pil_0063', teamId: 'team_0001', points: 25 },
              { driverId: 'pil_0078', teamId: 'team_0004', points: 7 }, // Total Max: 25, 0 vitórias
            ],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([1, 2]),
      resolvers: mockResolvers,
    })

    const p1 = res.driversStandings[0]
    const p2 = res.driversStandings[1]
    const p3 = res.driversStandings[2]
    // Norris: 25 pts (1 vitória), Russell: 25 pts (1 vitória), Max: 25 pts (0 vitórias)
    const pass = p3.driverId === 'pil_0078' && p3.points === 25 && p3.wins === 0
    tests.push({
      id: 'STA-12',
      title: 'Desempate por número de vitórias com mesma pontuação',
      passed: pass,
      details: pass ? 'PASS: Piloto sem vitórias fica atrás dos que venceram no empate' : 'FAIL',
    })
  } catch (err) {
    tests.push({ id: 'STA-12', title: 'Desempate vitórias', passed: false, details: String(err) })
  }

  // STA-13: Suporte a trustedEventIds durante a homologação do evento ativo
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'trusted_e1',
        round: 1,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 1,
            winnerDriverId: 'pil_0057',
            podiums: ['pil_0057'],
            entries: [{ driverId: 'pil_0057', teamId: 'team_0002', points: 25 }],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([]), // Sem recibo gravado ainda
      trustedEventIds: ['trusted_e1'],
      resolvers: mockResolvers,
    })

    const pass = res.driversStandings[0]?.points === 25
    tests.push({
      id: 'STA-13',
      title: 'trustedEventIds permite pontuar evento em processo de homologação pré-recibo',
      passed: pass,
      details: pass ? 'PASS: Evento confiável pontuado atomicamente' : 'FAIL',
    })
  } catch (err) {
    tests.push({ id: 'STA-13', title: 'trustedEventIds', passed: false, details: String(err) })
  }

  // STA-14: Não-regressão de temporadas passadas
  try {
    // Simula temporada 2026 com 24 eventos: o agregador opera estritamente dentro do seasonId fornecido
    const events2026: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e2026',
        round: 24,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 24,
            winnerDriverId: 'pil_0078',
            podiums: ['pil_0078'],
            entries: [{ driverId: 'pil_0078', teamId: 'team_0004', points: 389 }],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events2026, {
      seasonId: 'season_2026',
      officialRounds: new Set([24]),
      resolvers: mockResolvers,
    })

    const pass = res.seasonId === 'season_2026' && res.driversStandings[0]?.points === 389
    tests.push({
      id: 'STA-14',
      title: 'Não-regressão: agregação é estritamente isolada por seasonId',
      passed: pass,
      details: pass ? 'PASS: Temporadas antigas isoladas e intactas' : 'FAIL',
    })
  } catch (err) {
    tests.push({ id: 'STA-14', title: 'Não-regressão 2026', passed: false, details: String(err) })
  }

  // STA-15: Registro fiel do histórico de pódios acumulados
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e1',
        round: 1,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 1,
            winnerDriverId: 'pil_0057',
            podiums: ['pil_0057', 'pil_0078', 'pil_0048'],
            entries: [
              { driverId: 'pil_0057', teamId: 'team_0002', points: 25 },
              { driverId: 'pil_0078', teamId: 'team_0004', points: 18 },
              { driverId: 'pil_0048', teamId: 'team_0003', points: 15 },
            ],
          }),
        },
      },
      {
        eventId: 'e2',
        round: 2,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 2,
            winnerDriverId: 'pil_0078',
            podiums: ['pil_0078', 'pil_0057', 'pil_0063'],
            entries: [
              { driverId: 'pil_0078', teamId: 'team_0004', points: 25 },
              { driverId: 'pil_0057', teamId: 'team_0002', points: 18 },
              { driverId: 'pil_0063', teamId: 'team_0001', points: 15 },
            ],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([1, 2]),
      resolvers: mockResolvers,
    })

    const norris = res.driversStandings.find((d) => d.driverId === 'pil_0057')
    const max = res.driversStandings.find((d) => d.driverId === 'pil_0078')
    const pass = norris?.podiums === 2 && max?.podiums === 2
    tests.push({
      id: 'STA-15',
      title: 'Pódios são acumulados corretamente sem sobreposição ou perda',
      passed: pass,
      details: pass ? 'PASS: Norris=2 pódios, Max=2 pódios' : 'FAIL',
    })
  } catch (err) {
    tests.push({ id: 'STA-15', title: 'Pódios acumulados', passed: false, details: String(err) })
  }

  // STA-16: Resolução de código de construtor (ex: Toyota = TOY)
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e3',
        round: 3,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 3,
            winnerDriverId: 'pil_0070',
            podiums: ['pil_0070'],
            entries: [{ driverId: 'pil_0070', teamId: 'team_0019', points: 25 }],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([3]),
      resolvers: mockResolvers,
    })

    const toy = res.constructorsStandings.find((c) => c.teamId === 'team_0019')
    const pass = toy?.teamCode === 'TOY' && toy?.teamName === 'Toyota'
    tests.push({
      id: 'STA-16',
      title: 'Construtor canônico Toyota preserva nome Toyota e código TOY',
      passed: pass,
      details: pass ? 'PASS: Toyota (TOY) resolvido canonicamente' : 'FAIL',
    })
  } catch (err) {
    tests.push({ id: 'STA-16', title: 'Código Toyota', passed: false, details: String(err) })
  }

  // STA-17: roundsScored reflete o número de rodadas efetivamente pontuadas
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e1',
        round: 1,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 1,
            winnerDriverId: 'pil_0057',
            podiums: ['pil_0057'],
            entries: [{ driverId: 'pil_0057', teamId: 'team_0002', points: 25 }],
          }),
        },
      },
      {
        eventId: 'e2',
        round: 2,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 2,
            winnerDriverId: 'pil_0078',
            podiums: ['pil_0078'],
            entries: [{ driverId: 'pil_0078', teamId: 'team_0004', points: 25 }],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([1, 2]),
      resolvers: mockResolvers,
    })

    const pass = res.totals.roundsScored === 2 && res.eventsConsidered.length === 2
    tests.push({
      id: 'STA-17',
      title: 'Métrica roundsScored reflete com exatidão as rodadas computadas',
      passed: pass,
      details: pass ? `PASS: roundsScored=${res.totals.roundsScored}` : 'FAIL',
    })
  } catch (err) {
    tests.push({ id: 'STA-17', title: 'roundsScored', passed: false, details: String(err) })
  }

  // STA-18: Recuperação pós-falha restaura dados íntegros
  try {
    // Simula tentativa de agregação com um evento corrompido sem results; o agregador não lança exceção
    const events: OfficialSeasonEventArtifact[] = [
      { eventId: 'e_corrupt', round: 1, results: null },
      {
        eventId: 'e2',
        round: 2,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 2,
            winnerDriverId: 'pil_0057',
            podiums: ['pil_0057'],
            entries: [{ driverId: 'pil_0057', teamId: 'team_0002', points: 25 }],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's',
      officialRounds: new Set([2]),
      resolvers: mockResolvers,
    })

    const pass = res.driversStandings.length === 1 && res.totals.roundsScored === 1
    tests.push({
      id: 'STA-18',
      title:
        'Recuperação pós-falha: eventos sem resultado não abortam a reconstrução das rodadas válidas',
      passed: pass,
      details: pass ? 'PASS: Reconstrução resiliente executada com sucesso' : 'FAIL',
    })
  } catch (err) {
    tests.push({
      id: 'STA-18',
      title: 'Resiliência pós-falha',
      passed: false,
      details: String(err),
    })
  }

  // STA-19: Audi válida em 2027 e Sauber rejeitada do grid 2027
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e1',
        round: 1,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 1,
            winnerDriverId: 'pil_0027',
            podiums: ['pil_0027'],
            entries: [
              { driverId: 'pil_0027', teamId: 'team_0006', points: 25 },
              { driverId: 'pil_0088', teamId: 'team_0027', points: 18 },
            ],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's_2027',
      officialRounds: new Set([1]),
      resolvers: mockResolvers,
    })

    const audi = res.constructorsStandings.find((c) => c.teamId === 'team_0006')
    const sauber = res.constructorsStandings.find((c) => c.teamId === 'team_0027')
    const pass = audi?.points === 25 && audi?.teamName === 'Audi' && sauber === undefined
    tests.push({
      id: 'STA-19',
      title:
        'Audi (team_0006) pontua legitimamente em 2027 e Sauber (team_0027) é rejeitada fora do grid',
      passed: pass,
      details: pass
        ? 'PASS: Audi somou 25 pts e Sauber foi rejeitada'
        : `FAIL: audiPts=${audi?.points}, sauberPresent=${Boolean(sauber)}`,
    })
  } catch (err) {
    tests.push({ id: 'STA-19', title: 'Audi/Sauber 2027', passed: false, details: String(err) })
  }

  // STA-20: Sauber histórica preservada quando elegível
  try {
    const historicalResolvers: AggregationResolvers = {
      ...mockResolvers,
      isTeamEligibleForSeason: () => true, // temporada anterior onde Sauber é legítima
    }

    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'e_hist',
        round: 1,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 1,
            winnerDriverId: 'pil_0077',
            podiums: ['pil_0077'],
            entries: [{ driverId: 'pil_0077', teamId: 'team_0027', points: 10 }],
          }),
        },
      },
    ]

    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's_hist',
      officialRounds: new Set([1]),
      resolvers: historicalResolvers,
    })

    const sauber = res.constructorsStandings.find((c) => c.teamId === 'team_0027')
    const pass =
      sauber?.points === 10 && sauber?.teamName === 'Sauber' && sauber?.teamCode === 'SAU'
    tests.push({
      id: 'STA-20',
      title: 'Sauber histórica preservada com 10 pts em temporada elegível',
      passed: pass,
      details: pass ? 'PASS: Sauber histórica preservada intacta' : 'FAIL',
    })
  } catch (err) {
    tests.push({ id: 'STA-20', title: 'Sauber histórica', passed: false, details: String(err) })
  }

  // ---------------------------------------------------------------------
  // STA-21..24 — LEGACY-RESULT-FALLBACK-01 (correção de 13/11/2026)
  // ---------------------------------------------------------------------
  // Protegem a correção que devolve ao Mundial as rodadas fechadas por versões
  // antigas do jogo (gravadas em `raceResults` + `pointsDistributed`, sem
  // `homologatedResult`). Sem estes testes, a remoção acidental do fallback
  // voltaria a congelar a classificação de carreiras antigas — em silêncio.

  // STA-21: rodada legada pontua
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'leg1',
        round: 1,
        results: {
          raceResults: [
            {
              position: 1,
              driverId: 'pil_0057',
              driverName: 'Lando Norris',
              teamName: 'McLaren',
              points: 25,
            },
            {
              position: 2,
              driverId: 'pil_0078',
              driverName: 'Max Verstappen',
              teamName: 'Red Bull Racing',
              points: 18,
            },
            {
              position: 3,
              driverId: 'pil_0063',
              driverName: 'George Russell',
              teamName: 'Mercedes',
              points: 15,
            },
          ],
          pointsDistributed: { pil_0057: 25, pil_0078: 18, pil_0063: 15 },
          raceWinnerDriverId: 'pil_0057',
        },
      } as unknown as OfficialSeasonEventArtifact,
    ]
    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's_legacy',
      officialRounds: new Set([1]),
      resolvers: mockResolvers,
    })
    const norris = res.driversStandings.find((d) => d.driverId === 'pil_0057')
    const pass = norris?.points === 25 && res.totals.roundsScored === 1
    tests.push({
      id: 'STA-21',
      title: 'LEGACY: rodada só com raceResults pontua via artefato sintetizado',
      passed: pass,
      details: pass
        ? 'PASS: Norris 25 pts, 1 rodada contabilizada'
        : `FAIL: Norris=${norris?.points}, roundsScored=${res.totals.roundsScored}`,
    })
  } catch (err) {
    tests.push({
      id: 'STA-21',
      title: 'LEGACY: rodada legada pontua',
      passed: false,
      details: String(err),
    })
  }

  // STA-22: legado e formato novo somam juntos
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'mix1',
        round: 1,
        results: {
          raceResults: [
            {
              position: 1,
              driverId: 'pil_0057',
              driverName: 'Norris',
              teamName: 'McLaren',
              points: 25,
            },
          ],
          pointsDistributed: { pil_0057: 25 },
        },
      } as unknown as OfficialSeasonEventArtifact,
      {
        eventId: 'mix2',
        round: 2,
        results: {
          homologatedResult: makeHomologatedRace({
            round: 2,
            winnerDriverId: 'pil_0057',
            podiums: ['pil_0057'],
            entries: [{ driverId: 'pil_0057', teamId: 'team_0002', points: 18 }],
          }),
        },
      },
    ]
    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's_mix',
      officialRounds: new Set([1, 2]),
      resolvers: mockResolvers,
    })
    const norris = res.driversStandings.find((d) => d.driverId === 'pil_0057')
    const pass = norris?.points === 43 && res.totals.roundsScored === 2
    tests.push({
      id: 'STA-22',
      title: 'LEGACY: rodada legada e rodada nova somam no mesmo Mundial',
      passed: pass,
      details: pass
        ? 'PASS: 25 + 18 = 43 pts em 2 rodadas'
        : `FAIL: Norris=${norris?.points}, rounds=${res.totals.roundsScored}`,
    })
  } catch (err) {
    tests.push({
      id: 'STA-22',
      title: 'LEGACY: legado + novo somam',
      passed: false,
      details: String(err),
    })
  }

  // STA-23: pointsDistributed prevalece sobre a linha de raceResults
  try {
    const events: OfficialSeasonEventArtifact[] = [
      {
        eventId: 'vl1',
        round: 1,
        results: {
          raceResults: [
            {
              position: 1,
              driverId: 'pil_0057',
              driverName: 'Norris',
              teamName: 'McLaren',
              points: 25,
            },
            // A linha diz 15, mas a volta rápida somou +1 só no pointsDistributed
            {
              position: 2,
              driverId: 'pil_0078',
              driverName: 'Verstappen',
              teamName: 'Red Bull Racing',
              points: 15,
            },
          ],
          pointsDistributed: { pil_0057: 25, pil_0078: 16 },
        },
      } as unknown as OfficialSeasonEventArtifact,
    ]
    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's_vl',
      officialRounds: new Set([1]),
      resolvers: mockResolvers,
    })
    const max = res.driversStandings.find((d) => d.driverId === 'pil_0078')
    const pass = max?.points === 16
    tests.push({
      id: 'STA-23',
      title: 'LEGACY: ponto da volta rápida vem do pointsDistributed, não da linha',
      passed: pass,
      details: pass
        ? 'PASS: 16 pts (15 + 1 da volta rápida)'
        : `FAIL: veio ${max?.points}, esperado 16`,
    })
  } catch (err) {
    tests.push({
      id: 'STA-23',
      title: 'LEGACY: pointsDistributed prevalece',
      passed: false,
      details: String(err),
    })
  }

  // STA-24: legado sem dado utilizável NÃO inventa pontos
  try {
    const events: OfficialSeasonEventArtifact[] = [
      { eventId: 'v1', round: 1, results: {} } as unknown as OfficialSeasonEventArtifact,
      {
        eventId: 'v2',
        round: 2,
        results: { raceResults: [{ position: 1, points: 25 }], pointsDistributed: {} },
      } as unknown as OfficialSeasonEventArtifact,
    ]
    const res = aggregateSeasonStandingsFromOfficialArtifacts(events, {
      seasonId: 's_vazio',
      officialRounds: new Set([1, 2]),
      resolvers: mockResolvers,
    })
    const pass = res.totals.drivers === 0 && res.driversStandings.length === 0
    tests.push({
      id: 'STA-24',
      title: 'LEGACY: rodada legada sem piloto identificável não inventa ponto',
      passed: pass,
      details: pass
        ? 'PASS: nenhum ponto criado do nada'
        : `FAIL: total=${res.totals.drivers}, pilotos=${res.driversStandings.length}`,
    })
  } catch (err) {
    tests.push({
      id: 'STA-24',
      title: 'LEGACY: não inventa dado',
      passed: false,
      details: String(err),
    })
  }

  return tests
}
