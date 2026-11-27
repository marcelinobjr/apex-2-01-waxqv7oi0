// src/data/isolatedUserAnalyticsTests.ts
// APEX GP MANAGER 2.0 — ANLY-01: SUÍTE DE TESTES DE MÉTRICAS DE USO POR USUÁRIO
// Casos de Teste UA-01 até UA-20 conforme especificação estrita do ticket:
//
// UA-01: primeiro acesso correto (menor timestamp entre users.created e access_log)
// UA-02: último acesso correto (maior timestamp entre users.last_login_at, access_log e sessões)
// UA-03: número de carreiras correto (filtra por user_id e exclui inativos/soft-deleted)
// UA-04: dias ativos contam datas distintas (2h seg + 30m ter + 1h sex = activeDays 3)
// UA-05: heartbeat ativo soma tempo (sessão ativa acumula active_seconds)
// UA-06: inatividade >5min deixa de somar (idle timeout de 300s interrompe acúmulo de tempo)
// UA-07: retorno da atividade volta a contabilizar (usuário interage e o tempo volta a somar)
// UA-08: aba oculta não acumula tempo indefinidamente (document.visibilityState !== 'visible' bloqueia)
// UA-09: tempo diário soma múltiplas sessões do mesmo dia
// UA-10: tempo total soma todos os dias válidos
// UA-11: sessão atravessando tarde/noite divide o tempo (ex: 17:50 -> 18:30: 10m TARDE + 30m NOITE)
// UA-12: preferência por tempo ativo, não nº de logins (ex: 5 logins curtos de manhã vs 3h à noite -> NIGHT)
// UA-13: usuário predominantemente de manhã -> MORNING
// UA-14: predominantemente tarde -> AFTERNOON
// UA-15: predominantemente noite -> NIGHT
// UA-16: dados antigos não recebem tempo de jogo inventado (inicia em 0s, preserva 1º/último acesso)
// UA-17: SUPERADMIN pode consultar métricas agregadas (isUserAdmin valida SUPERADMIN/ADMIN)
// UA-18: usuário comum não pode consultar métricas dos demais (PLAYER bloqueado para agregações)
// UA-19: reload não duplica sessão/tempo (reutilização de sessão e checagem de intervalo)
// UA-20: heartbeats repetidos não contabilizam o mesmo intervalo duas vezes (idempotência temporal)

import {
  computeUserUsageMetrics,
  resolveFirstAccessAt,
  resolveLastAccessAt,
  splitIntervalIntoPeriods,
  determinePreferredPeriod,
  type UserPlaySessionRecord,
} from '@/services/userAnalyticsService'
import {
  isUserCurrentlyActive,
  processHeartbeatTick,
  type SessionTrackerState,
  INACTIVITY_TIMEOUT_MS,
} from '@/services/userPlaySessionTracker'
import { isUserAdmin } from '@/services/authorizationService'

export interface TestCaseResult {
  id: string
  name: string
  ok: boolean
  details: string
}

export function runUserAnalyticsTestSuite(): TestCaseResult[] {
  const results: TestCaseResult[] = []

  // UA-01: primeiro acesso correto
  try {
    const userCreated = '2026-01-10T10:00:00.000Z'
    const earlierLog = '2026-01-05T08:30:00.000Z'
    const laterLog = '2026-01-15T12:00:00.000Z'

    const res1 = resolveFirstAccessAt(userCreated, earlierLog)
    const res2 = resolveFirstAccessAt(userCreated, laterLog)

    const ok = res1 === earlierLog && res2 === userCreated
    results.push({
      id: 'UA-01',
      name: 'Primeiro acesso correto (menor timestamp canônico entre user.created e access_log)',
      ok,
      details: ok
        ? 'Primeiro acesso canônico elegeu o timestamp mais antigo corretamente.'
        : `Falha: res1=${res1}, res2=${res2}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-01',
      name: 'Primeiro acesso correto',
      ok: false,
      details: String(err),
    })
  }

  // UA-02: último acesso correto
  try {
    const lastLogin = '2026-04-10T14:00:00.000Z'
    const logAccess = '2026-04-15T18:00:00.000Z'
    const sessionActive = '2026-04-20T21:00:00.000Z'

    const res = resolveLastAccessAt(lastLogin, logAccess, sessionActive)
    const ok = res === sessionActive
    results.push({
      id: 'UA-02',
      name: 'Último acesso correto (maior timestamp entre last_login, access_log e sessões)',
      ok,
      details: ok
        ? 'Último acesso canônico elegeu o timestamp mais recente corretamente.'
        : `Falha: res=${res}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-02',
      name: 'Último acesso correto',
      ok: false,
      details: String(err),
    })
  }

  // UA-03: número de carreiras correto
  try {
    const careers = [
      { id: 'c1', user_id: 'usr_target', active: true },
      { id: 'c2', user_id: 'usr_target', active: true },
      { id: 'c3', user_id: 'usr_target', active: false }, // arquivada / inativa
      { id: 'c4', user_id: 'usr_other', active: true }, // outro usuário
    ]

    const metrics = computeUserUsageMetrics({
      userId: 'usr_target',
      careers,
    })

    const ok = metrics.careerCount === 2
    results.push({
      id: 'UA-03',
      name: 'Número de carreiras correto (filtra por user_id e desconsidera soft-deleted)',
      ok,
      details: ok
        ? `Contou exatamente 2 carreiras válidas para o usuário alvo.`
        : `Falha: careerCount=${metrics.careerCount}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-03',
      name: 'Número de carreiras correto',
      ok: false,
      details: String(err),
    })
  }

  // UA-04: dias ativos contam datas distintas
  try {
    const sessions: UserPlaySessionRecord[] = [
      {
        id: 's1',
        user_id: 'u1',
        started_at: '2026-04-10T10:00:00.000Z',
        last_active_at: '2026-04-10T12:00:00.000Z',
        active_seconds: 7200, // 2h na sexta
        created: '',
        updated: '',
      },
      {
        id: 's2',
        user_id: 'u1',
        started_at: '2026-04-11T14:00:00.000Z',
        last_active_at: '2026-04-11T14:30:00.000Z',
        active_seconds: 1800, // 30min no sábado
        created: '',
        updated: '',
      },
      {
        id: 's3',
        user_id: 'u1',
        started_at: '2026-04-11T16:00:00.000Z',
        last_active_at: '2026-04-11T16:20:00.000Z',
        active_seconds: 1200, // +20min no sábado (mesmo dia)
        created: '',
        updated: '',
      },
      {
        id: 's4',
        user_id: 'u1',
        started_at: '2026-04-13T20:00:00.000Z',
        last_active_at: '2026-04-13T21:00:00.000Z',
        active_seconds: 3600, // 1h na segunda
        created: '',
        updated: '',
      },
    ]

    const metrics = computeUserUsageMetrics({
      userId: 'u1',
      sessions,
    })

    const ok = metrics.activeDays === 3 // 10, 11 e 13
    results.push({
      id: 'UA-04',
      name: 'Dias ativos contam datas distintas com tempo ativo',
      ok,
      details: ok
        ? 'Contou exatamente 3 dias distintos mesmo com 4 sessões em 3 datas.'
        : `Falha: activeDays=${metrics.activeDays}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-04',
      name: 'Dias ativos contam datas distintas',
      ok: false,
      details: String(err),
    })
  }

  // UA-05: heartbeat ativo soma tempo
  try {
    const baseNow = 1776000000000
    const mockState: SessionTrackerState = {
      currentSessionId: 'sess_05',
      userId: 'usr_05',
      sessionStartedAt: baseNow,
      lastActivityTimestamp: baseNow,
      lastHeartbeatSentAt: baseNow,
      accumulatedActiveSeconds: 0,
      periodBreakdown: { morningSeconds: 0, afternoonSeconds: 0, nightSeconds: 0 },
      isActive: true,
      isDocumentVisible: true,
    }

    const tickTime = baseNow + 60_000 // 60s depois
    const { addedSeconds } = processHeartbeatTick(tickTime, mockState)

    const ok = addedSeconds === 60 && mockState.accumulatedActiveSeconds === 60
    results.push({
      id: 'UA-05',
      name: 'Heartbeat ativo soma tempo ativo',
      ok,
      details: ok
        ? 'Heartbeat adicionou 60 segundos com sucesso ao tempo ativo acumulado.'
        : `Falha: addedSeconds=${addedSeconds}, total=${mockState.accumulatedActiveSeconds}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-05',
      name: 'Heartbeat ativo soma tempo',
      ok: false,
      details: String(err),
    })
  }

  // UA-06: inatividade >5min deixa de somar
  try {
    const baseNow = 1776000000000
    const mockState: SessionTrackerState = {
      currentSessionId: 'sess_06',
      userId: 'usr_06',
      sessionStartedAt: baseNow,
      lastActivityTimestamp: baseNow, // última atividade no instante 0
      lastHeartbeatSentAt: baseNow + 310_000, // 5min e 10s depois
      accumulatedActiveSeconds: 300,
      periodBreakdown: { morningSeconds: 0, afternoonSeconds: 0, nightSeconds: 0 },
      isActive: false,
      isDocumentVisible: true,
    }

    const tickTime = baseNow + 370_000 // 6min e 10s depois (idle = 370s > 300s)
    const { addedSeconds } = processHeartbeatTick(tickTime, mockState)

    const ok = addedSeconds === 0 && mockState.accumulatedActiveSeconds === 300
    results.push({
      id: 'UA-06',
      name: 'Inatividade > 5min (300s) deixa de somar tempo',
      ok,
      details: ok
        ? 'Usuário ocioso há mais de 5min não teve tempo adicionado no tick.'
        : `Falha: addedSeconds=${addedSeconds}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-06',
      name: 'Inatividade >5min deixa de somar',
      ok: false,
      details: String(err),
    })
  }

  // UA-07: retorno da atividade volta a contabilizar
  try {
    const baseNow = 1776000000000
    const mockState: SessionTrackerState = {
      currentSessionId: 'sess_07',
      userId: 'usr_07',
      sessionStartedAt: baseNow,
      lastActivityTimestamp: baseNow,
      lastHeartbeatSentAt: baseNow + 400_000,
      accumulatedActiveSeconds: 300,
      periodBreakdown: { morningSeconds: 0, afternoonSeconds: 0, nightSeconds: 0 },
      isActive: false,
      isDocumentVisible: true,
    }

    // Usuário interage novamente no instante 420s
    mockState.lastActivityTimestamp = baseNow + 420_000
    mockState.lastHeartbeatSentAt = baseNow + 420_000 // início do novo bloco ativo

    const tickTime = baseNow + 480_000 // 60s após a retomada
    const { addedSeconds } = processHeartbeatTick(tickTime, mockState)

    const ok = addedSeconds === 60 && mockState.accumulatedActiveSeconds === 360
    results.push({
      id: 'UA-07',
      name: 'Retorno da atividade volta a contabilizar',
      ok,
      details: ok
        ? 'Após nova interação, heartbeat retomou acúmulo de 60 segundos.'
        : `Falha: addedSeconds=${addedSeconds}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-07',
      name: 'Retorno da atividade volta a contabilizar',
      ok: false,
      details: String(err),
    })
  }

  // UA-08: aba oculta não acumula tempo indefinidamente
  try {
    const baseNow = 1776000000000
    const mockState: SessionTrackerState = {
      currentSessionId: 'sess_08',
      userId: 'usr_08',
      sessionStartedAt: baseNow,
      lastActivityTimestamp: baseNow,
      lastHeartbeatSentAt: baseNow,
      accumulatedActiveSeconds: 120,
      periodBreakdown: { morningSeconds: 0, afternoonSeconds: 0, nightSeconds: 0 },
      isActive: true,
      isDocumentVisible: false, // ABA OCULTA
    }

    const tickTime = baseNow + 60_000
    const activeCheck = isUserCurrentlyActive(tickTime, mockState)
    const { addedSeconds } = processHeartbeatTick(tickTime, mockState)

    const ok = !activeCheck && addedSeconds === 0 && mockState.accumulatedActiveSeconds === 120
    results.push({
      id: 'UA-08',
      name: 'Aba oculta (visibilityState !== visible) não acumula tempo',
      ok,
      details: ok
        ? 'Aba oculta bloqueou acúmulo de tempo ativo mesmo dentro da janela de interação.'
        : `Falha: addedSeconds=${addedSeconds}, activeCheck=${activeCheck}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-08',
      name: 'Aba oculta não acumula tempo indefinidamente',
      ok: false,
      details: String(err),
    })
  }

  // UA-09: tempo diário soma múltiplas sessões
  try {
    const today = '2026-04-25'
    const sessions: UserPlaySessionRecord[] = [
      {
        id: 's1',
        user_id: 'u9',
        started_at: `${today}T08:00:00.000`,
        last_active_at: `${today}T08:30:00.000`,
        active_seconds: 1800,
        created: '',
        updated: '',
      },
      {
        id: 's2',
        user_id: 'u9',
        started_at: `${today}T14:00:00.000`,
        last_active_at: `${today}T14:45:00.000`,
        active_seconds: 2700,
        created: '',
        updated: '',
      },
      {
        id: 's3',
        user_id: 'u9',
        started_at: '2026-04-24T10:00:00.000', // ontem
        last_active_at: '2026-04-24T10:20:00.000',
        active_seconds: 1200,
        created: '',
        updated: '',
      },
    ]

    const metrics = computeUserUsageMetrics({
      userId: 'u9',
      sessions,
      todayDateKey: today,
    })

    const ok = metrics.playTimeTodaySeconds === 4500 // 1800 + 2700
    results.push({
      id: 'UA-09',
      name: 'Tempo diário soma múltiplas sessões do dia corrente',
      ok,
      details: ok
        ? `Tempo de hoje totalizou 4500s (1800s + 2700s).`
        : `Falha: playTimeTodaySeconds=${metrics.playTimeTodaySeconds}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-09',
      name: 'Tempo diário soma múltiplas sessões',
      ok: false,
      details: String(err),
    })
  }

  // UA-10: tempo total soma todos os dias
  try {
    const sessions: UserPlaySessionRecord[] = [
      {
        id: 's1',
        user_id: 'u10',
        started_at: '2026-04-20T10:00:00.000Z',
        last_active_at: '2026-04-20T11:00:00.000Z',
        active_seconds: 3600,
        created: '',
        updated: '',
      },
      {
        id: 's2',
        user_id: 'u10',
        started_at: '2026-04-21T10:00:00.000Z',
        last_active_at: '2026-04-21T11:30:00.000Z',
        active_seconds: 5400,
        created: '',
        updated: '',
      },
    ]

    const metrics = computeUserUsageMetrics({
      userId: 'u10',
      sessions,
    })

    const ok = metrics.playTimeTotalSeconds === 9000 // 3600 + 5400
    results.push({
      id: 'UA-10',
      name: 'Tempo total soma todas as sessões e dias',
      ok,
      details: ok
        ? `Tempo total acumulado de 9000s somado com fidelidade.`
        : `Falha: playTimeTotalSeconds=${metrics.playTimeTotalSeconds}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-10',
      name: 'Tempo total soma todos os dias',
      ok: false,
      details: String(err),
    })
  }

  // UA-11: sessão atravessando tarde/noite divide o tempo proporcionalmente
  try {
    // 17:50 até 18:30 (40 minutos = 2400s: 10 min = 600s TARDE, 30 min = 1800s NOITE)
    const start = new Date(2026, 3, 25, 17, 50, 0, 0)
    const end = new Date(2026, 3, 25, 18, 30, 0, 0)

    const split = splitIntervalIntoPeriods(start, end)
    const ok =
      split.morningSeconds === 0 && split.afternoonSeconds === 600 && split.nightSeconds === 1800

    results.push({
      id: 'UA-11',
      name: 'Sessão atravessando tarde e noite divide o tempo entre as faixas',
      ok,
      details: ok
        ? `Divisão exata: Tarde=${split.afternoonSeconds}s (10m), Noite=${split.nightSeconds}s (30m).`
        : `Falha: afternoon=${split.afternoonSeconds}, night=${split.nightSeconds}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-11',
      name: 'Sessão atravessando tarde/noite divide o tempo',
      ok: false,
      details: String(err),
    })
  }

  // UA-12: preferência por tempo ativo, não nº de logins
  try {
    // Usuário fez 5 logins de manhã (10min cada = 50min total)
    // Mas jogou 3h (180min) à noite num único acesso
    const breakdown = {
      morningSeconds: 50 * 60,
      afternoonSeconds: 0,
      nightSeconds: 180 * 60,
    }

    const pref = determinePreferredPeriod(breakdown)
    const ok = pref === 'NIGHT'
    results.push({
      id: 'UA-12',
      name: 'Preferência horária avalia tempo ativo acumulado, não quantidade de logins',
      ok,
      details: ok
        ? `Horário preferencial eleito: ${pref} com base em 180min vs 50min.`
        : `Falha: pref=${pref}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-12',
      name: 'Preferência por tempo ativo, não nº de logins',
      ok: false,
      details: String(err),
    })
  }

  // UA-13: usuário predominantemente de manhã -> MORNING
  try {
    const pref = determinePreferredPeriod({
      morningSeconds: 7200, // 2h
      afternoonSeconds: 1800, // 30min
      nightSeconds: 900, // 15min
    })
    const ok = pref === 'MORNING'
    results.push({
      id: 'UA-13',
      name: 'Usuário predominantemente de manhã -> MORNING',
      ok,
      details: ok ? 'Preferência MORNING identificada com sucesso.' : `Falha: pref=${pref}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-13',
      name: 'Usuário predominantemente de manhã -> MORNING',
      ok: false,
      details: String(err),
    })
  }

  // UA-14: predominantemente tarde -> AFTERNOON
  try {
    const pref = determinePreferredPeriod({
      morningSeconds: 1200,
      afternoonSeconds: 5000,
      nightSeconds: 1000,
    })
    const ok = pref === 'AFTERNOON'
    results.push({
      id: 'UA-14',
      name: 'Usuário predominantemente de tarde -> AFTERNOON',
      ok,
      details: ok ? 'Preferência AFTERNOON identificada com sucesso.' : `Falha: pref=${pref}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-14',
      name: 'Predominantemente tarde -> AFTERNOON',
      ok: false,
      details: String(err),
    })
  }

  // UA-15: predominantemente noite -> NIGHT
  try {
    const pref = determinePreferredPeriod({
      morningSeconds: 100,
      afternoonSeconds: 200,
      nightSeconds: 10000,
    })
    const ok = pref === 'NIGHT'
    results.push({
      id: 'UA-15',
      name: 'Usuário predominantemente de noite -> NIGHT',
      ok,
      details: ok ? 'Preferência NIGHT identificada com sucesso.' : `Falha: pref=${pref}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-15',
      name: 'Predominantemente noite -> NIGHT',
      ok: false,
      details: String(err),
    })
  }

  // UA-16: dados antigos não recebem tempo de jogo inventado
  try {
    // Usuário antigo sem registros de sessões em user_play_sessions
    const metrics = computeUserUsageMetrics({
      userId: 'usr_legacy',
      userCreated: '2025-10-01T00:00:00.000Z',
      lastLoginAt: '2026-03-01T10:00:00.000Z',
      careers: [{ id: 'c1' }],
      sessions: [], // nenhuma sessão registrada ainda
    })

    const ok =
      metrics.playTimeTotalSeconds === 0 &&
      metrics.playTimeTodaySeconds === 0 &&
      metrics.activeDays === 0 &&
      metrics.preferredAccessPeriod === 'NONE' &&
      metrics.firstAccessAt === '2025-10-01T00:00:00.000Z' &&
      metrics.lastAccessAt === '2026-03-01T10:00:00.000Z' &&
      metrics.careerCount === 1

    results.push({
      id: 'UA-16',
      name: 'Usuários legados mantêm dados históricos sem tempo de jogo inventado',
      ok,
      details: ok
        ? 'Tempo de jogo iniciado em 0s, primeiro/último acesso históricos preservados.'
        : `Falha: total=${metrics.playTimeTotalSeconds}, first=${metrics.firstAccessAt}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-16',
      name: 'Dados antigos não recebem tempo inventado',
      ok: false,
      details: String(err),
    })
  }

  // UA-17: SUPERADMIN pode consultar métricas agregadas
  try {
    const superAdminUser = { id: 'usr_super', role: 'SUPERADMIN' }
    const adminUser = { id: 'usr_admin', role: 'admin' }

    const ok = isUserAdmin(superAdminUser) && isUserAdmin(adminUser)
    results.push({
      id: 'UA-17',
      name: 'SUPERADMIN e Administradores possuem autorização para métricas agregadas',
      ok,
      details: ok
        ? 'Validação de permissão administrativa aprovada para papéis SUPERADMIN e admin.'
        : 'Falha na verificação de permissão administrativa.',
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-17',
      name: 'SUPERADMIN pode consultar métricas agregadas',
      ok: false,
      details: String(err),
    })
  }

  // UA-18: usuário comum não pode consultar métricas dos demais
  try {
    const playerUser = { id: 'usr_player', role: 'PLAYER' }
    const ordinaryUser = { id: 'usr_user', role: 'user' }

    const ok = !isUserAdmin(playerUser) && !isUserAdmin(ordinaryUser)
    results.push({
      id: 'UA-18',
      name: 'Usuários comuns (PLAYER/user) bloqueados para métricas agregadas dos demais',
      ok,
      details: ok
        ? 'Permissão negada com segurança para usuários não-administradores.'
        : 'Falha: usuário comum autorizado indevidamente.',
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-18',
      name: 'Usuário comum não pode consultar métricas dos demais',
      ok: false,
      details: String(err),
    })
  }

  // UA-19: reload não duplica sessão/tempo
  try {
    // Simulação de verificação de idempotência no restabelecimento da sessão
    const baseNow = 1776000000000
    const state: SessionTrackerState = {
      currentSessionId: 'sess_19',
      userId: 'usr_19',
      sessionStartedAt: baseNow,
      lastActivityTimestamp: baseNow,
      lastHeartbeatSentAt: baseNow,
      accumulatedActiveSeconds: 100,
      periodBreakdown: { morningSeconds: 0, afternoonSeconds: 0, nightSeconds: 0 },
      isActive: true,
      isDocumentVisible: true,
    }

    // Tick com tempo decorrido = 0 (reload imediato ou tick simultâneo)
    const { addedSeconds } = processHeartbeatTick(baseNow, state)
    const ok = addedSeconds === 0 && state.accumulatedActiveSeconds === 100

    results.push({
      id: 'UA-19',
      name: 'Reload/tick imediato não duplica tempo ou sessão',
      ok,
      details: ok
        ? 'Passagem de tempo zero decorrida manteve tempo acumulado sem duplicações.'
        : `Falha: addedSeconds=${addedSeconds}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-19',
      name: 'Reload não duplica sessão/tempo',
      ok: false,
      details: String(err),
    })
  }

  // UA-20: heartbeats repetidos não contabilizam o mesmo intervalo duas vezes
  try {
    const baseNow = 1776000000000
    const state: SessionTrackerState = {
      currentSessionId: 'sess_20',
      userId: 'usr_20',
      sessionStartedAt: baseNow,
      lastActivityTimestamp: baseNow,
      lastHeartbeatSentAt: baseNow,
      accumulatedActiveSeconds: 0,
      periodBreakdown: { morningSeconds: 0, afternoonSeconds: 0, nightSeconds: 0 },
      isActive: true,
      isDocumentVisible: true,
    }

    // Primeiro tick aos 60s
    const tick1 = processHeartbeatTick(baseNow + 60_000, state)
    // Segundo tick no mesmo instante exato ou chamado em duplicidade (repetido)
    const tick2 = processHeartbeatTick(baseNow + 60_000, state)

    const ok =
      tick1.addedSeconds === 60 && tick2.addedSeconds === 0 && state.accumulatedActiveSeconds === 60

    results.push({
      id: 'UA-20',
      name: 'Heartbeats repetidos não contabilizam o mesmo intervalo duas vezes (idempotência)',
      ok,
      details: ok
        ? 'Segundo heartbeat no mesmo timestamp somou 0 segundos com sucesso.'
        : `Falha: tick1=${tick1.addedSeconds}, tick2=${tick2.addedSeconds}, total=${state.accumulatedActiveSeconds}`,
    })
  } catch (err: unknown) {
    results.push({
      id: 'UA-20',
      name: 'Heartbeats repetidos não contabilizam o mesmo intervalo duas vezes',
      ok: false,
      details: String(err),
    })
  }

  return results
}
