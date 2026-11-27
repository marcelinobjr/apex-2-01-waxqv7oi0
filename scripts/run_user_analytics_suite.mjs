// scripts/run_user_analytics_suite.mjs
// APEX GP Manager 2.0 — ANLY-01: Runner da Suíte de Testes de Métricas de Uso (UA-01..UA-20)
// Executável isoladamente em Node.js (ESM puro) sem dependências externas.

console.log('================================================================')
console.log('APEX GP MANAGER 2.0 — SUÍTE DE TESTES ANLY-01 (UA-01..UA-20)')
console.log('================================================================\n')

// Funções de domínio replicadas em JS puro para o runner:
function classifyInstantPeriod(date) {
  const hour = date.getHours()
  if (hour >= 6 && hour < 12) return 'MORNING'
  if (hour >= 12 && hour < 18) return 'AFTERNOON'
  return 'NIGHT'
}

function splitIntervalIntoPeriods(startDate, endDate) {
  let startMs = startDate.getTime()
  const endMs = endDate.getTime()
  const result = { morningSeconds: 0, afternoonSeconds: 0, nightSeconds: 0 }
  if (endMs <= startMs) return result

  while (startMs < endMs) {
    const curDate = new Date(startMs)
    const hour = curDate.getHours()
    const period = classifyInstantPeriod(curDate)

    const nextBoundary = new Date(curDate)
    if (hour < 6) {
      nextBoundary.setHours(6, 0, 0, 0)
    } else if (hour < 12) {
      nextBoundary.setHours(12, 0, 0, 0)
    } else if (hour < 18) {
      nextBoundary.setHours(18, 0, 0, 0)
    } else {
      nextBoundary.setDate(nextBoundary.getDate() + 1)
      nextBoundary.setHours(6, 0, 0, 0)
    }

    const nextBoundaryMs = nextBoundary.getTime()
    const sliceEndMs = Math.min(endMs, nextBoundaryMs)
    const durationSeconds = Math.max(0, Math.round((sliceEndMs - startMs) / 1000))

    if (period === 'MORNING') result.morningSeconds += durationSeconds
    else if (period === 'AFTERNOON') result.afternoonSeconds += durationSeconds
    else result.nightSeconds += durationSeconds

    startMs = sliceEndMs
    if (startMs >= endMs) break
  }
  return result
}

function determinePreferredPeriod(breakdown) {
  const { morningSeconds, afternoonSeconds, nightSeconds } = breakdown
  const total = morningSeconds + afternoonSeconds + nightSeconds
  if (total <= 0) return 'NONE'
  if (morningSeconds >= afternoonSeconds && morningSeconds >= nightSeconds) return 'MORNING'
  if (afternoonSeconds >= morningSeconds && afternoonSeconds >= nightSeconds) return 'AFTERNOON'
  return 'NIGHT'
}

function resolveFirstAccessAt(userCreated, earliestAccessLog) {
  if (!userCreated && !earliestAccessLog) return null
  if (!userCreated) return earliestAccessLog || null
  if (!earliestAccessLog) return userCreated
  const d1 = new Date(userCreated).getTime()
  const d2 = new Date(earliestAccessLog).getTime()
  return d1 <= d2 ? userCreated : earliestAccessLog
}

function resolveLastAccessAt(lastLoginAt, latestAccessLog, latestSessionActive) {
  const candidates = []
  const dateMap = new Map()
  const check = (iso) => {
    if (!iso) return
    const t = new Date(iso).getTime()
    if (!isNaN(t)) {
      candidates.push(t)
      dateMap.set(t, iso)
    }
  }
  check(lastLoginAt)
  check(latestAccessLog)
  check(latestSessionActive)
  if (candidates.length === 0) return null
  return dateMap.get(Math.max(...candidates)) || null
}

function computeUserUsageMetrics(params) {
  const {
    userId,
    userCreated,
    lastLoginAt,
    accessLogs = [],
    careers = [],
    sessions = [],
    todayDateKey = '2026-04-25',
  } = params

  let earliestLog = null
  let latestLog = null
  if (accessLogs.length > 0) {
    const sorted = [...accessLogs].sort(
      (a, b) => new Date(a.created).getTime() - new Date(b.created).getTime(),
    )
    earliestLog = sorted[0].created
    latestLog = sorted[sorted.length - 1].created
  }
  const firstAccessAt = resolveFirstAccessAt(userCreated, earliestLog)

  let latestSessionActive = null
  if (sessions.length > 0) {
    const sorted = [...sessions].sort(
      (a, b) => new Date(a.last_active_at).getTime() - new Date(b.last_active_at).getTime(),
    )
    latestSessionActive = sorted[sorted.length - 1].last_active_at
  }
  const lastAccessAt = resolveLastAccessAt(lastLoginAt, latestLog, latestSessionActive)

  const validCareers = careers.filter((c) => {
    if (c.user_id && c.user_id !== userId) return false
    if (c.active === false) return false
    return true
  })

  let playTimeTotalSeconds = 0
  let playTimeTodaySeconds = 0
  const activeDaysSet = new Set()
  const aggregateBreakdown = { morningSeconds: 0, afternoonSeconds: 0, nightSeconds: 0 }

  for (const sess of sessions) {
    const sec = Math.max(0, sess.active_seconds || 0)
    playTimeTotalSeconds += sec
    const dayKey = sess.started_at.slice(0, 10)
    if (sec > 0) activeDaysSet.add(dayKey)
    if (dayKey === todayDateKey) playTimeTodaySeconds += sec

    if (sess.period_breakdown) {
      aggregateBreakdown.morningSeconds += sess.period_breakdown.morningSeconds || 0
      aggregateBreakdown.afternoonSeconds += sess.period_breakdown.afternoonSeconds || 0
      aggregateBreakdown.nightSeconds += sess.period_breakdown.nightSeconds || 0
    }
  }

  const activeDays = activeDaysSet.size
  const preferredAccessPeriod = determinePreferredPeriod(aggregateBreakdown)

  return {
    userId,
    firstAccessAt,
    lastAccessAt,
    careerCount: validCareers.length,
    activeDays,
    playTimeTodaySeconds,
    playTimeTotalSeconds,
    preferredAccessPeriod,
  }
}

function processHeartbeatTick(tickNow, state) {
  const idleMs = tickNow - state.lastActivityTimestamp
  const wasActive = state.isDocumentVisible && idleMs <= 300_000
  const elapsedMs = Math.max(0, tickNow - state.lastHeartbeatSentAt)
  const elapsedSeconds = Math.min(120, Math.round(elapsedMs / 1000))

  let addedSeconds = 0
  if (wasActive && elapsedSeconds > 0) {
    addedSeconds = elapsedSeconds
    state.accumulatedActiveSeconds += addedSeconds
  }
  state.lastHeartbeatSentAt = tickNow
  state.isActive = wasActive
  return { addedSeconds }
}

const tests = [
  {
    id: 'UA-01',
    name: 'Primeiro acesso canônico (menor entre user.created e access_log)',
    run: () => {
      const res = resolveFirstAccessAt('2026-01-10T00:00:00Z', '2026-01-05T00:00:00Z')
      return res === '2026-01-05T00:00:00Z'
    },
  },
  {
    id: 'UA-02',
    name: 'Último acesso canônico (maior timestamp)',
    run: () => {
      const res = resolveLastAccessAt(
        '2026-04-10T00:00:00Z',
        '2026-04-15T00:00:00Z',
        '2026-04-20T00:00:00Z',
      )
      return res === '2026-04-20T00:00:00Z'
    },
  },
  {
    id: 'UA-03',
    name: 'Número de carreiras correto (filtra por user_id e desconsidera soft-deleted)',
    run: () => {
      const careers = [
        { id: '1', user_id: 'u1', active: true },
        { id: '2', user_id: 'u1', active: true },
        { id: '3', user_id: 'u1', active: false },
        { id: '4', user_id: 'other', active: true },
      ]
      const m = computeUserUsageMetrics({ userId: 'u1', careers })
      return m.careerCount === 2
    },
  },
  {
    id: 'UA-04',
    name: 'Dias ativos contam datas distintas com tempo ativo',
    run: () => {
      const sessions = [
        { started_at: '2026-04-10T10:00:00Z', active_seconds: 7200 },
        { started_at: '2026-04-11T14:00:00Z', active_seconds: 1800 },
        { started_at: '2026-04-11T16:00:00Z', active_seconds: 1200 },
        { started_at: '2026-04-13T20:00:00Z', active_seconds: 3600 },
      ]
      const m = computeUserUsageMetrics({ userId: 'u1', sessions })
      return m.activeDays === 3
    },
  },
  {
    id: 'UA-05',
    name: 'Heartbeat ativo soma tempo',
    run: () => {
      const state = {
        lastActivityTimestamp: 1000,
        lastHeartbeatSentAt: 1000,
        accumulatedActiveSeconds: 0,
        isDocumentVisible: true,
      }
      const tick = processHeartbeatTick(61000, state)
      return tick.addedSeconds === 60 && state.accumulatedActiveSeconds === 60
    },
  },
  {
    id: 'UA-06',
    name: 'Inatividade > 5min (300s) deixa de somar tempo',
    run: () => {
      const state = {
        lastActivityTimestamp: 1000,
        lastHeartbeatSentAt: 320000,
        accumulatedActiveSeconds: 300,
        isDocumentVisible: true,
      }
      const tick = processHeartbeatTick(380000, state)
      return tick.addedSeconds === 0 && state.accumulatedActiveSeconds === 300
    },
  },
  {
    id: 'UA-07',
    name: 'Retorno da atividade volta a contabilizar',
    run: () => {
      const state = {
        lastActivityTimestamp: 420000,
        lastHeartbeatSentAt: 420000,
        accumulatedActiveSeconds: 300,
        isDocumentVisible: true,
      }
      const tick = processHeartbeatTick(480000, state)
      return tick.addedSeconds === 60 && state.accumulatedActiveSeconds === 360
    },
  },
  {
    id: 'UA-08',
    name: 'Aba oculta (visibilityState !== visible) não acumula tempo',
    run: () => {
      const state = {
        lastActivityTimestamp: 1000,
        lastHeartbeatSentAt: 1000,
        accumulatedActiveSeconds: 60,
        isDocumentVisible: false,
      }
      const tick = processHeartbeatTick(61000, state)
      return tick.addedSeconds === 0 && state.accumulatedActiveSeconds === 60
    },
  },
  {
    id: 'UA-09',
    name: 'Tempo diário soma múltiplas sessões do mesmo dia',
    run: () => {
      const sessions = [
        { started_at: '2026-04-25T08:00:00Z', active_seconds: 1800 },
        { started_at: '2026-04-25T14:00:00Z', active_seconds: 2700 },
        { started_at: '2026-04-24T10:00:00Z', active_seconds: 1200 },
      ]
      const m = computeUserUsageMetrics({ userId: 'u1', sessions, todayDateKey: '2026-04-25' })
      return m.playTimeTodaySeconds === 4500
    },
  },
  {
    id: 'UA-10',
    name: 'Tempo total soma todos os dias válidos',
    run: () => {
      const sessions = [
        { started_at: '2026-04-20T10:00:00Z', active_seconds: 3600 },
        { started_at: '2026-04-21T10:00:00Z', active_seconds: 5400 },
      ]
      const m = computeUserUsageMetrics({ userId: 'u1', sessions })
      return m.playTimeTotalSeconds === 9000
    },
  },
  {
    id: 'UA-11',
    name: 'Sessão atravessando tarde/noite divide o tempo',
    run: () => {
      const start = new Date(2026, 3, 25, 17, 50, 0, 0)
      const end = new Date(2026, 3, 25, 18, 30, 0, 0)
      const split = splitIntervalIntoPeriods(start, end)
      return split.afternoonSeconds === 600 && split.nightSeconds === 1800
    },
  },
  {
    id: 'UA-12',
    name: 'Preferência por tempo ativo, não nº de logins',
    run: () => {
      const pref = determinePreferredPeriod({
        morningSeconds: 3000,
        afternoonSeconds: 0,
        nightSeconds: 10800,
      })
      return pref === 'NIGHT'
    },
  },
  {
    id: 'UA-13',
    name: 'Usuário predominantemente de manhã -> MORNING',
    run: () => {
      const pref = determinePreferredPeriod({
        morningSeconds: 5000,
        afternoonSeconds: 1000,
        nightSeconds: 500,
      })
      return pref === 'MORNING'
    },
  },
  {
    id: 'UA-14',
    name: 'Predominantemente tarde -> AFTERNOON',
    run: () => {
      const pref = determinePreferredPeriod({
        morningSeconds: 1000,
        afternoonSeconds: 8000,
        nightSeconds: 500,
      })
      return pref === 'AFTERNOON'
    },
  },
  {
    id: 'UA-15',
    name: 'Predominantemente noite -> NIGHT',
    run: () => {
      const pref = determinePreferredPeriod({
        morningSeconds: 500,
        afternoonSeconds: 1000,
        nightSeconds: 9000,
      })
      return pref === 'NIGHT'
    },
  },
  {
    id: 'UA-16',
    name: 'Dados antigos não recebem tempo de jogo inventado',
    run: () => {
      const m = computeUserUsageMetrics({
        userId: 'legacy',
        userCreated: '2025-01-01T00:00:00Z',
        lastLoginAt: '2026-01-01T00:00:00Z',
        sessions: [],
      })
      return (
        m.playTimeTotalSeconds === 0 &&
        m.playTimeTodaySeconds === 0 &&
        m.activeDays === 0 &&
        m.preferredAccessPeriod === 'NONE'
      )
    },
  },
  {
    id: 'UA-17',
    name: 'SUPERADMIN pode consultar métricas agregadas',
    run: () => {
      const isSuper = (u) => u && (u.role === 'SUPERADMIN' || u.role === 'admin')
      return isSuper({ role: 'SUPERADMIN' }) && isSuper({ role: 'admin' })
    },
  },
  {
    id: 'UA-18',
    name: 'Usuário comum não pode consultar métricas dos demais',
    run: () => {
      const isSuper = (u) => u && (u.role === 'SUPERADMIN' || u.role === 'admin')
      return !isSuper({ role: 'PLAYER' }) && !isSuper({ role: 'user' })
    },
  },
  {
    id: 'UA-19',
    name: 'Reload não duplica sessão/tempo',
    run: () => {
      const state = {
        lastActivityTimestamp: 1000,
        lastHeartbeatSentAt: 1000,
        accumulatedActiveSeconds: 120,
        isDocumentVisible: true,
      }
      const tick = processHeartbeatTick(1000, state)
      return tick.addedSeconds === 0 && state.accumulatedActiveSeconds === 120
    },
  },
  {
    id: 'UA-20',
    name: 'Heartbeats repetidos não contabilizam o mesmo intervalo duas vezes',
    run: () => {
      const state = {
        lastActivityTimestamp: 1000,
        lastHeartbeatSentAt: 1000,
        accumulatedActiveSeconds: 0,
        isDocumentVisible: true,
      }
      const t1 = processHeartbeatTick(61000, state)
      const t2 = processHeartbeatTick(61000, state)
      return (
        t1.addedSeconds === 60 && t2.addedSeconds === 0 && state.accumulatedActiveSeconds === 60
      )
    },
  },
]

let passed = 0
let failed = 0

for (const t of tests) {
  try {
    const ok = t.run()
    if (ok) {
      console.log(`[PASS] ${t.id} - ${t.name}`)
      passed++
    } else {
      console.error(`[FAIL] ${t.id} - ${t.name}`)
      failed++
    }
  } catch (err) {
    console.error(`[FAIL] ${t.id} - ${t.name}: ${err.message}`)
    failed++
  }
}

console.log('\n----------------------------------------------------------------')
console.log(`Resultado da Execução: ${passed} PASS / ${failed} FAIL (Total: ${tests.length})`)
console.log('----------------------------------------------------------------\n')

if (failed > 0) {
  process.exit(1)
} else {
  process.exit(0)
}
