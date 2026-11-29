// =============================================================================
// FASE 0.2-B1.1 (29/11/2026) — INTEGRIDADE POR IDENTIDADE, 3 ESTADOS E REVISÃO
// =============================================================================
// Cenários exigidos pela OS: INT-01..09, REV-01..03, ISO-01, COB-01.
// Executa o acumulador REAL. Nenhum stub de banco: as funções sob teste são puras.
// Não repete caso já coberto por STA/SAR/AUT — cada caso aqui cobre uma regra que
// as 50 suítes anteriores NÃO exercitavam.

import {
  aggregateSeasonStandingsFromOfficialArtifacts,
  assessOfficialResultIntegrity,
  auditSessionIdentity,
  classifyRebuildDecision,
  type OfficialSeasonEventArtifact,
  type AggregationResolvers,
  type StandingsAccumResult,
} from '@/services/seasonStandingsAccumulator'

export interface IdentityTestCaseResult {
  id: string
  title: string
  passed: boolean
  details: string
}

const resolvers: AggregationResolvers = {
  driverName: (id, n) => n || id,
  teamName: (id, n) => n || id,
  teamCode: (id, n) => n || 'T',
  isIdLikeOrEmpty: () => false,
  isTeamEligibleForSeason: () => true,
}

function race(opts: {
  round: number
  drivers: Array<{ id: string; team?: string; pts?: number; pos?: number; st?: string }>
  revision?: number
  withClassification?: boolean
}) {
  const drivers = opts.drivers
  return {
    officialResultId: `res_r${opts.round}_v${opts.revision ?? 1}`,
    status: 'HOMOLOGATED',
    sourceRevision: opts.revision ?? 1,
    winnerDriverId: drivers[0]?.id,
    podiumDriverIds: drivers.slice(0, 3).map((d) => d.id),
    classification:
      opts.withClassification === false
        ? []
        : drivers.map((d, i) => ({
            position: d.pos ?? i + 1,
            driverId: d.id,
            driverName: d.id,
            teamId: d.team ?? 'team_0001',
            teamName: d.team ?? 'team_0001',
            teamCode: 'T',
            points: d.pts ?? 0,
            classificationStatus: d.st ?? 'CLASSIFIED',
          })),
    pointsDistributed: Object.fromEntries(drivers.map((d) => [d.id, d.pts ?? 0])),
  }
}

function ev(
  round: number,
  results: Record<string, unknown>,
  eventId?: string,
): OfficialSeasonEventArtifact {
  return {
    eventId: eventId || `e${round}`,
    round,
    results: results as OfficialSeasonEventArtifact['results'],
  }
}

const pts = (r: StandingsAccumResult, id: string) =>
  r.driversStandings.find((d) => d.driverId === id)?.points ?? 0

const GRID6 = ['a', 'b', 'c', 'd', 'e', 'f']

export function runStandingsIdentityTestSuite(): IdentityTestCaseResult[] {
  const out: IdentityTestCaseResult[] = []
  const push = (id: string, title: string, passed: boolean, details: string) =>
    out.push({ id, title, passed, details })

  const corrida6 = () =>
    race({
      round: 1,
      drivers: GRID6.map((id, i) => ({ id, team: `team_000${i % 3}`, pts: 25 - i })),
    })

  // INT-01 — esperados == oficiais: identidade COMPROVADA, pontua e é INTEGRO
  {
    const r = aggregateSeasonStandingsFromOfficialArtifacts(
      [ev(1, { homologatedResult: corrida6() })],
      {
        seasonId: 's',
        officialRounds: new Set([1]),
        careerId: 'c1',
        resolvers,
        expectedParticipantsByRound: { 1: GRID6 },
      },
    )
    push(
      'INT-01',
      'Identidade comprovada: esperados = oficiais ⇒ INTEGRO e pontua',
      r.coverage.state === 'INTEGRO' &&
        r.coverage.reconciledSessions.length === 0 &&
        r.flaggedResults.length === 0 &&
        pts(r, 'a') === 25,
      `state=${r.coverage.state}, flagged=${r.flaggedResults.length}, reconciliadas=${r.coverage.reconciledSessions.length}, a=${pts(r, 'a')}`,
    )
  }

  // INT-02 — esperado ausente SEM registro: contradição provada ⇒ INVALIDO
  {
    const so5 = race({
      round: 1,
      drivers: GRID6.slice(0, 5).map((id, i) => ({ id, team: 'team_0001', pts: 25 - i })),
    })
    const r = aggregateSeasonStandingsFromOfficialArtifacts([ev(1, { homologatedResult: so5 })], {
      seasonId: 's',
      officialRounds: new Set([1]),
      careerId: 'c1',
      resolvers,
      expectedParticipantsByRound: { 1: GRID6 },
    })
    const sinalizado = r.flaggedResults.some((f) => f.reasons.some((x) => x.includes('TRUNCADA')))
    push(
      'INT-02',
      'Esperado ausente sem registro ⇒ INVALIDO (truncamento comprovado)',
      r.coverage.state === 'INVALIDO' && sinalizado && pts(r, 'a') === 0,
      `state=${r.coverage.state}, sinalizado=${sinalizado}, pontos=${pts(r, 'a')}, motivos=${JSON.stringify(r.flaggedResults[0]?.reasons || [])}`,
    )
  }

  // INT-03 — ausência COM registro (DNS justificado) não é contradição
  {
    const so5 = race({
      round: 1,
      drivers: GRID6.slice(0, 5).map((id, i) => ({ id, team: 'team_0001', pts: 25 - i })),
    })
    const r = aggregateSeasonStandingsFromOfficialArtifacts([ev(1, { homologatedResult: so5 })], {
      seasonId: 's',
      officialRounds: new Set([1]),
      careerId: 'c1',
      resolvers,
      expectedParticipantsByRound: { 1: GRID6 },
      absenceRecordsByRound: { 1: { f: 'DNS_POR_LESAO' } },
    })
    push(
      'INT-03',
      'Ausência justificada por registro (DNS/lesão) ⇒ INTEGRO, não é truncamento',
      r.coverage.state === 'INTEGRO' && r.flaggedResults.length === 0 && pts(r, 'a') === 25,
      `state=${r.coverage.state}, flagged=${r.flaggedResults.length}, a=${pts(r, 'a')}`,
    )
  }

  // INT-04 — inesperado COM registro (substituto) é legítimo; sem registro, não
  {
    const grid5 = GRID6.slice(0, 5)
    const comSubstituto = race({
      round: 1,
      drivers: [...grid5, 'sub_x'].map((id, i) => ({ id, team: 'team_0001', pts: 25 - i })),
    })
    const semRegistro = aggregateSeasonStandingsFromOfficialArtifacts(
      [ev(1, { homologatedResult: comSubstituto })],
      {
        seasonId: 's',
        officialRounds: new Set([1]),
        careerId: 'c1',
        resolvers,
        expectedParticipantsByRound: { 1: grid5 },
      },
    )
    const comRegistro = aggregateSeasonStandingsFromOfficialArtifacts(
      [ev(1, { homologatedResult: comSubstituto })],
      {
        seasonId: 's',
        officialRounds: new Set([1]),
        careerId: 'c1',
        resolvers,
        expectedParticipantsByRound: { 1: grid5 },
        substitutionRecordsByRound: { 1: { sub_x: 'SUBSTITUTO_CONVOCADO' } },
      },
    )
    push(
      'INT-04',
      'Classificado inesperado: sem registro ⇒ INVALIDO; com registro ⇒ INTEGRO',
      semRegistro.coverage.state === 'INVALIDO' && comRegistro.coverage.state === 'INTEGRO',
      `sem registro=${semRegistro.coverage.state} (${JSON.stringify(semRegistro.flaggedResults[0]?.reasons || [])}), com registro=${comRegistro.coverage.state}`,
    )
  }

  // INT-05 — duplicidade na classificação é contradição
  {
    const comDuplicata = race({
      round: 1,
      drivers: [
        { id: 'a', team: 'team_0001', pts: 25 },
        { id: 'a', team: 'team_0001', pts: 18 },
      ],
    })
    const aud = auditSessionIdentity(comDuplicata, { expectedParticipants: ['a'] })
    push(
      'INT-05',
      'Piloto duplicado na classificação ⇒ INVALIDO (não soma duas vezes)',
      aud.status === 'INVALIDO' && aud.duplicados.includes('a'),
      `status=${aud.status}, duplicados=${JSON.stringify(aud.duplicados)}, motivos=${JSON.stringify(aud.reasons)}`,
    )
  }

  // INT-06 — vínculo piloto-equipe divergente do grid é contradição
  {
    const audOk = auditSessionIdentity(
      race({ round: 1, drivers: [{ id: 'a', team: 'team_0001', pts: 25 }] }),
      { expectedParticipants: ['a'], expectedTeamByDriver: { a: 'team_0001' } },
    )
    const audRuim = auditSessionIdentity(
      race({ round: 1, drivers: [{ id: 'a', team: 'team_0009', pts: 25 }] }),
      { expectedParticipants: ['a'], expectedTeamByDriver: { a: 'team_0001' } },
    )
    push(
      'INT-06',
      'Vínculo piloto-equipe: igual ⇒ INTEGRO; divergente ⇒ INVALIDO',
      audOk.status === 'INTEGRO' &&
        audRuim.status === 'INVALIDO' &&
        audRuim.reasons.some((r) => r.startsWith('VINCULO_DIVERGENTE')),
      `ok=${audOk.status}, divergente=${audRuim.status} (${JSON.stringify(audRuim.reasons)})`,
    )
  }

  // INT-07 — registrado != classificado != elegível: DNF/DNS/DSQ contam presença
  {
    const linhas = [
      { id: 'a', team: 'team_0001', pts: 25, st: 'CLASSIFIED' },
      { id: 'b', team: 'team_0002', pts: 0, st: 'DNF' },
      { id: 'c', team: 'team_0003', pts: 0, st: 'DNS' },
      { id: 'd', team: 'team_0001', pts: 0, st: 'DSQ' },
    ]
    const aud = auditSessionIdentity(race({ round: 1, drivers: linhas }), {
      expectedParticipants: ['a', 'b', 'c', 'd'],
    })
    const integ = assessOfficialResultIntegrity(race({ round: 1, drivers: linhas }), {
      expectedParticipants: ['a', 'b', 'c', 'd'],
    })
    push(
      'INT-07',
      'DNF/DNS/DSQ contam como PRESENTES (registrado ≠ classificado)',
      aud.status === 'INTEGRO' && aud.ausentes.length === 0 && integ.status === 'INTEGRO',
      `auditoria=${aud.status}, ausentes=${JSON.stringify(aud.ausentes)}, integridade=${integ.status}`,
    )
  }

  // INT-08 — sem participantes esperados: NÃO COMPROVÁVEL, não é erro
  {
    const r = aggregateSeasonStandingsFromOfficialArtifacts(
      [ev(1, { homologatedResult: corrida6() })],
      { seasonId: 's', officialRounds: new Set([1]), careerId: 'c1', resolvers },
    )
    push(
      'INT-08',
      'Sem esperados ⇒ RECONCILIACAO: pontua, mas não autoriza substituir classificação',
      r.coverage.state === 'RECONCILIACAO' &&
        r.flaggedResults.length === 0 &&
        pts(r, 'a') === 25 &&
        classifyRebuildDecision(r) === 'RECONCILIAR',
      `state=${r.coverage.state}, a=${pts(r, 'a')}, decisão=${classifyRebuildDecision(r)}`,
    )
  }

  // INT-09 — posição repetida entre pilotos distintos é contradição
  {
    const aud = auditSessionIdentity(
      race({
        round: 1,
        drivers: [
          { id: 'a', team: 'team_0001', pts: 25, pos: 1 },
          { id: 'b', team: 'team_0002', pts: 18, pos: 1 },
        ],
      }),
      { expectedParticipants: ['a', 'b'] },
    )
    push(
      'INT-09',
      'Posição de chegada repetida entre dois pilotos ⇒ INVALIDO',
      aud.status === 'INVALIDO' && aud.reasons.some((r) => r.startsWith('POSICAO_REPETIDA')),
      `status=${aud.status}, motivos=${JSON.stringify(aud.reasons)}`,
    )
  }

  // REV-01 — revisão vigente INDEPENDENTE por sessão (GP não cai pela Sprint)
  {
    const v1 = ev(
      1,
      {
        homologatedResult: race({
          round: 1,
          revision: 1,
          drivers: [{ id: 'a', team: 'team_0001', pts: 25 }],
        }),
        homologatedSprintResult: race({
          round: 1,
          revision: 1,
          drivers: [{ id: 'a', team: 'team_0001', pts: 8 }],
        }),
      },
      'e1',
    )
    const v2 = ev(
      1,
      {
        homologatedResult: race({
          round: 1,
          revision: 1,
          drivers: [{ id: 'a', team: 'team_0001', pts: 25 }],
        }),
        homologatedSprintResult: race({
          round: 1,
          revision: 2,
          drivers: [{ id: 'a', team: 'team_0001', pts: 7 }],
        }),
      },
      'e1',
    )
    const r = aggregateSeasonStandingsFromOfficialArtifacts([v1, v2], {
      seasonId: 's',
      officialRounds: new Set([1]),
      careerId: 'c1',
      resolvers,
    })
    push(
      'REV-01',
      'Revisão vigente por SESSÃO: Sprint v2 não derruba o GP v1',
      pts(r, 'a') === 32,
      `a=${pts(r, 'a')} (esperado 25 GP v1 + 7 Sprint v2 = 32; 33 somaria a Sprint v1, 7 perderia o GP)`,
    )
  }

  // REV-02 — revisão nova da Sprint SUBSTITUI, não soma; GP intacto
  {
    const r = aggregateSeasonStandingsFromOfficialArtifacts(
      [
        ev(
          2,
          {
            homologatedResult: race({
              round: 2,
              drivers: [{ id: 'a', team: 'team_0001', pts: 18 }],
            }),
            homologatedSprintResult: race({
              round: 2,
              revision: 1,
              drivers: [{ id: 'a', team: 'team_0001', pts: 8 }],
            }),
          },
          'e2',
        ),
        ev(
          2,
          {
            homologatedResult: race({
              round: 2,
              drivers: [{ id: 'a', team: 'team_0001', pts: 18 }],
            }),
            homologatedSprintResult: race({
              round: 2,
              revision: 3,
              drivers: [{ id: 'a', team: 'team_0001', pts: 5 }],
            }),
          },
          'e2',
        ),
      ],
      { seasonId: 's', officialRounds: new Set([2]), careerId: 'c1', resolvers },
    )
    push(
      'REV-02',
      'Revisão sucessiva da Sprint substitui (sem somar) e preserva o GP',
      pts(r, 'a') === 23,
      `a=${pts(r, 'a')} (esperado 18 GP + 5 Sprint v3 = 23; 31 somaria as duas Sprints)`,
    )
  }

  // REV-03 — a mesma revisão repetida em eventos distintos não acumula
  {
    const mesmo = () =>
      ev(
        3,
        {
          homologatedResult: race({ round: 3, drivers: [{ id: 'a', team: 'team_0001', pts: 25 }] }),
        },
        'e3',
      )
    const r = aggregateSeasonStandingsFromOfficialArtifacts([mesmo(), mesmo(), mesmo()], {
      seasonId: 's',
      officialRounds: new Set([3]),
      careerId: 'c1',
      resolvers,
    })
    push(
      'REV-03',
      'Mesma revisão repetida três vezes não acumula pontos',
      pts(r, 'a') === 25,
      `a=${pts(r, 'a')} (esperado 25 uma única vez)`,
    )
  }

  // ISO-01 — identidade = carreira+temporada+campeonato+evento+sessão
  {
    const mk = (championshipId: string) =>
      aggregateSeasonStandingsFromOfficialArtifacts(
        [
          ev(1, {
            homologatedResult: race({
              round: 1,
              drivers: [{ id: 'a', team: 'team_0001', pts: 25 }],
            }),
            homologatedSprintResult: race({
              round: 1,
              drivers: [{ id: 'a', team: 'team_0001', pts: 8 }],
            }),
          }),
        ],
        { seasonId: 'S1', officialRounds: new Set([1]), careerId: 'c1', championshipId, resolvers },
      )
    const f1 = mk('F1')
    const ch = mk('CH')
    const isolado = pts(f1, 'a') === 33 && pts(ch, 'a') === 33 && f1.seasonId === ch.seasonId
    push(
      'ISO-01',
      'Identidade da sessão: mesma rodada/sessão em campeonatos distintos não colide',
      isolado,
      `F1=${pts(f1, 'a')} (GP 25 + Sprint 8), CH=${pts(ch, 'a')}, temporada comum=${f1.seasonId === ch.seasonId}`,
    )
  }

  // COB-01 — os 7 estados, cada um por evidência independente
  {
    const cal = {
      rounds: [
        { round: 1, hasSprint: false },
        { round: 2, hasSprint: false },
        { round: 3, hasSprint: false },
        { round: 4, hasSprint: false },
        { round: 6, hasSprint: false, status: 'CANCELLED' },
        { round: 7, hasSprint: false },
        { round: 8, hasSprint: false },
      ],
    }
    const r = aggregateSeasonStandingsFromOfficialArtifacts(
      [
        ev(1, {
          homologatedResult: race({ round: 1, drivers: [{ id: 'a', team: 'team_0001', pts: 25 }] }),
        }),
        { eventId: 'e2', round: 2, status: 'COMPLETED', results: null },
        ev(3, {
          homologatedResult: {
            ...race({ round: 3, drivers: [{ id: 'a', team: 'team_0001', pts: 25 }] }),
            status: 'PROVISIONAL',
          },
        }),
        ev(4, {
          homologatedResult: race({
            round: 4,
            drivers: [{ id: 'a', team: 'team_0001', pts: 25, pos: 0 }],
          }),
        }),
        ev(6, {
          homologatedResult: race({ round: 6, drivers: [{ id: 'a', team: 'team_0001', pts: 25 }] }),
        }),
        ev(7, {
          homologatedResult: race({ round: 7, drivers: [{ id: 'a', team: 'team_0001', pts: 25 }] }),
        }),
        { eventId: 'e8', round: 8, status: 'SCHEDULED', results: null },
      ],
      {
        seasonId: 's',
        officialRounds: new Set([1, 3, 4, 6, 7]),
        careerId: 'c1',
        resolvers,
        calendar: cal,
        upToRound: 8,
        expectedParticipantsByRound: { 1: ['a'], 3: ['a'], 4: ['a'], 6: ['a'] },
      },
    )
    const estadoDe = (round: number) =>
      r.coverage.expectedSessions.find((x) => x.round === round && x.session === 'RACE')?.state
    const mapa = {
      concluida: estadoDe(1),
      semResultado: estadoDe(2),
      aguardando: estadoDe(3),
      invalida: estadoDe(4),
      futura: estadoDe(8),
      cancelada: estadoDe(6),
      naoComprovada: estadoDe(7),
    }
    const certo =
      mapa.concluida === 'COMPLETED' &&
      mapa.semResultado === 'COMPLETED_NO_RESULT' &&
      mapa.aguardando === 'AWAITING_HOMOLOG' &&
      mapa.invalida === 'INVALID' &&
      mapa.futura === 'SCHEDULED' &&
      mapa.cancelada === 'CANCELLED' &&
      mapa.naoComprovada === 'NOT_PROVABLE' &&
      r.coverage.state === 'INVALIDO'
    push(
      'COB-01',
      'Sete estados de cobertura decididos por evidência independente',
      certo,
      `estados=${JSON.stringify(mapa)}, coverage.state=${r.coverage.state}, decisão=${classifyRebuildDecision(r)}`,
    )
  }

  return out
}
