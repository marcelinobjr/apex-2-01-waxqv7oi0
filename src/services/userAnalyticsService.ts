// src/services/userAnalyticsService.ts
// APEX GP MANAGER 2.0 — ANLY-01: SERVIÇO CANÔNICO DE TELEMETRIA E MÉTRICAS DE USO
//
// Regras obrigatórias do TICKET:
// 1. PRINCÍPIO: usar o que já existe (access_log, users, careers). Instrumentação nova para duração real e faixas.
// 2. MÉTRICAS: firstAccessAt, lastAccessAt, careerCount, activeDays, playTimeTodaySeconds, playTimeTotalSeconds, preferredAccessPeriod.
//    Opcionalmente: averageDailyPlayTimeSeconds, lastSessionDurationSeconds.
// 3. PRIMEIRO ACESSO: Regra canônica única: menor timestamp entre access_log (evento mais antigo) e users.created.
// 4. ÚLTIMO ACESSO: maior timestamp entre users.last_login_at e último registro em access_log (ou user_play_sessions.last_active_at).
// 5. NÚMERO DE CARREIRAS: contar carreiras válidas pertencentes ao usuário (user_id), sem duplicar por season.
// 6. DIAS ATIVOS: número de datas distintas (YYYY-MM-DD) com tempo ativo contabilizado em user_play_sessions (active_seconds > 0).
// 7. TEMPO DE JOGO: medição por active_seconds de sessões válidas (não apenas logout - login).
// 8-15. SESSÕES E TEMPO TOTAL: playTimeTotalSeconds = soma de active_seconds das sessões do usuário.
// 16-17. TEMPO POR DIA E HOJE: agregação diária (YYYY-MM-DD); playTimeTodaySeconds pela soma do dia corrente (timezone do sistema).
// 18-20. HORÁRIO PREFERENCIAL:
//    - MANHÃ: 06:00 – 11:59 (06:00:00 até 11:59:59.999)
//    - TARDE: 12:00 – 17:59 (12:00:00 até 17:59:59.999)
//    - NOITE: 18:00 – 05:59 (18:00:00 até 05:59:59.999)
//    - Divisão proporcional exata ao atravessar fronteiras de horário!
//    - Preferência definida pelo maior tempo acumulado em segundos entre as 3 faixas.
// 21. ESTRUTURA CONSOLIDADA: getUserUsageMetrics(userId) e getUsersUsageMetrics() para SUPERADMIN/admin.
// 23. PRIVACIDADE / ESCOPO: getUsersUsageMetrics() restrito a SUPERADMIN/ADMIN via authorizationService.
// 26. DADOS ANTIGOS: usuários pré-ANLY-01 mantêm primeiro/último acesso históricos, carreiras atuais; tempo total/diário começa em 0 (sem inventar tempo).
// 28. FORMATAÇÃO: formatPlayTime(seconds), formatAccessPeriod(period).

import pb from '@/lib/pocketbase/client'
import { isUserAdmin } from './authorizationService'

export type AccessPeriod = 'MORNING' | 'AFTERNOON' | 'NIGHT'

export interface AccessPeriodBreakdown {
  morningSeconds: number
  afternoonSeconds: number
  nightSeconds: number
}

export interface UserPlaySessionRecord {
  id: string
  user_id: string
  started_at: string
  last_active_at: string
  ended_at?: string
  active_seconds: number
  access_period?: 'MORNING' | 'AFTERNOON' | 'NIGHT' | 'MIXED'
  period_breakdown?: AccessPeriodBreakdown
  is_closed?: boolean
  created: string
  updated: string
}

export interface UserUsageMetrics {
  userId: string
  userName?: string
  userEmail?: string
  role?: string
  firstAccessAt: string | null
  lastAccessAt: string | null
  careerCount: number
  activeDays: number
  playTimeTodaySeconds: number
  playTimeTotalSeconds: number
  averageDailyPlayTimeSeconds: number
  lastSessionDurationSeconds: number
  preferredAccessPeriod: AccessPeriod | 'NONE'
  periodBreakdown: AccessPeriodBreakdown
  dailyHistory: Record<string, number> // YYYY-MM-DD -> activeSeconds
}

/**
 * Classifica um timestamp ISO em uma das 3 faixas horárias canônicas:
 * MANHÃ: 06:00 – 11:59
 * TARDE: 12:00 – 17:59
 * NOITE: 18:00 – 05:59
 */
export function classifyInstantPeriod(date: Date): AccessPeriod {
  const hour = date.getHours()
  if (hour >= 6 && hour < 12) {
    return 'MORNING'
  }
  if (hour >= 12 && hour < 18) {
    return 'AFTERNOON'
  }
  return 'NIGHT'
}

/**
 * Calcula a divisão precisa de um intervalo [start, end] em segundos
 * entre as faixas MANHÃ, TARDE e NOITE, mesmo atravessando múltiplas faixas.
 */
export function splitIntervalIntoPeriods(startDate: Date, endDate: Date): AccessPeriodBreakdown {
  let startMs = startDate.getTime()
  const endMs = endDate.getTime()

  const result: AccessPeriodBreakdown = {
    morningSeconds: 0,
    afternoonSeconds: 0,
    nightSeconds: 0,
  }

  if (endMs <= startMs) {
    return result
  }

  // Percorre minuto a minuto ou por fatias até a próxima fronteira
  while (startMs < endMs) {
    const curDate = new Date(startMs)
    const hour = curDate.getHours()
    const period = classifyInstantPeriod(curDate)

    // Calcula o próximo timestamp de fronteira horária
    // Fronteiras: 06:00, 12:00, 18:00
    const nextBoundary = new Date(curDate)
    if (hour < 6) {
      nextBoundary.setHours(6, 0, 0, 0)
    } else if (hour < 12) {
      nextBoundary.setHours(12, 0, 0, 0)
    } else if (hour < 18) {
      nextBoundary.setHours(18, 0, 0, 0)
    } else {
      // Passa da meia-noite até 06:00 do dia seguinte
      nextBoundary.setDate(nextBoundary.getDate() + 1)
      nextBoundary.setHours(6, 0, 0, 0)
    }

    const nextBoundaryMs = nextBoundary.getTime()
    const sliceEndMs = Math.min(endMs, nextBoundaryMs)
    const durationSeconds = Math.max(0, Math.round((sliceEndMs - startMs) / 1000))

    if (period === 'MORNING') {
      result.morningSeconds += durationSeconds
    } else if (period === 'AFTERNOON') {
      result.afternoonSeconds += durationSeconds
    } else {
      result.nightSeconds += durationSeconds
    }

    // Avança para o fim da fatia
    startMs = sliceEndMs
    // Prevenção contra loop infinito em bugs de data
    if (startMs >= endMs) break
  }

  return result
}

/**
 * Determina o horário preferencial canônico a partir do tempo acumulado nas faixas.
 * Em caso de empate ou ausência de tempo ativo, retorna a maior faixa ou 'NONE'.
 */
export function determinePreferredPeriod(breakdown: AccessPeriodBreakdown): AccessPeriod | 'NONE' {
  const { morningSeconds, afternoonSeconds, nightSeconds } = breakdown
  const total = morningSeconds + afternoonSeconds + nightSeconds
  if (total <= 0) return 'NONE'

  if (morningSeconds >= afternoonSeconds && morningSeconds >= nightSeconds) {
    return 'MORNING'
  }
  if (afternoonSeconds >= morningSeconds && afternoonSeconds >= nightSeconds) {
    return 'AFTERNOON'
  }
  return 'NIGHT'
}

/**
 * Retorna a chave do dia local YYYY-MM-DD.
 */
export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Formatação canônica de tempo de jogo (ticket item 28):
 * "< 60 min" -> "42 min"
 * ">= 60 min" -> "2h 18min"
 * 0 segundos -> "0 min"
 */
export function formatPlayTime(totalSeconds: number): string {
  if (!totalSeconds || totalSeconds <= 0) return '0 min'

  const totalMinutes = Math.floor(totalSeconds / 60)
  if (totalMinutes < 60) {
    return `${totalMinutes} min`
  }

  const hours = Math.floor(totalMinutes / 60)
  const remainingMinutes = totalMinutes % 60
  if (remainingMinutes === 0) {
    return `${hours}h`
  }
  return `${hours}h ${remainingMinutes}min`
}

/**
 * Formata o período de preferência em português (ticket item 28):
 * MANHÃ / TARDE / NOITE
 */
export function formatAccessPeriod(period: AccessPeriod | 'NONE'): string {
  switch (period) {
    case 'MORNING':
      return 'Manhã'
    case 'AFTERNOON':
      return 'Tarde'
    case 'NIGHT':
      return 'Noite'
    default:
      return '-'
  }
}

/**
 * Regra Canônica do Primeiro Acesso (Ticket item 3):
 * Menor timestamp entre users.created e access_log (mais antigo).
 */
export function resolveFirstAccessAt(
  userCreated?: string | null,
  earliestAccessLog?: string | null,
): string | null {
  if (!userCreated && !earliestAccessLog) return null
  if (!userCreated) return earliestAccessLog ?? null
  if (!earliestAccessLog) return userCreated

  const d1 = new Date(userCreated).getTime()
  const d2 = new Date(earliestAccessLog).getTime()
  return d1 <= d2 ? userCreated : earliestAccessLog
}

/**
 * Regra Canônica do Último Acesso (Ticket item 4):
 * Maior timestamp entre users.last_login_at e access_log mais recente.
 */
export function resolveLastAccessAt(
  lastLoginAt?: string | null,
  latestAccessLog?: string | null,
  latestSessionActive?: string | null,
): string | null {
  const candidates: number[] = []
  const dateMap = new Map<number, string>()

  const checkAndAdd = (iso?: string | null) => {
    if (!iso) return
    const t = new Date(iso).getTime()
    if (!isNaN(t)) {
      candidates.push(t)
      dateMap.set(t, iso)
    }
  }

  checkAndAdd(lastLoginAt)
  checkAndAdd(latestAccessLog)
  checkAndAdd(latestSessionActive)

  if (candidates.length === 0) return null
  const max = Math.max(...candidates)
  return dateMap.get(max) ?? null
}

/**
 * Calcula métricas consolidadas em memória para um conjunto de dados brutos
 * (usado tanto pelo serviço quanto pelos testes unitários isolados).
 */
export function computeUserUsageMetrics(params: {
  userId: string
  userName?: string
  userEmail?: string
  role?: string
  userCreated?: string | null
  lastLoginAt?: string | null
  accessLogs?: Array<{ created: string }>
  careers?: Array<{ id: string; user_id?: string; active?: boolean }>
  sessions?: UserPlaySessionRecord[]
  todayDateKey?: string
}): UserUsageMetrics {
  const {
    userId,
    userName,
    userEmail,
    role,
    userCreated,
    lastLoginAt,
    accessLogs = [],
    careers = [],
    sessions = [],
    todayDateKey = getLocalDateKey(),
  } = params

  // 1. Primeiro Acesso
  let earliestLog: string | null = null
  let latestLog: string | null = null
  if (accessLogs.length > 0) {
    const sorted = [...accessLogs].sort(
      (a, b) => new Date(a.created).getTime() - new Date(b.created).getTime(),
    )
    earliestLog = sorted[0].created
    latestLog = sorted[sorted.length - 1].created
  }
  const firstAccessAt = resolveFirstAccessAt(userCreated, earliestLog)

  // 2. Último Acesso
  let latestSessionActive: string | null = null
  if (sessions.length > 0) {
    const sortedSessions = [...sessions].sort(
      (a, b) => new Date(a.last_active_at).getTime() - new Date(b.last_active_at).getTime(),
    )
    latestSessionActive = sortedSessions[sortedSessions.length - 1].last_active_at
  }
  const lastAccessAt = resolveLastAccessAt(lastLoginAt, latestLog, latestSessionActive)

  // 3. Número de Carreiras (somente deste usuário e válidas)
  const validCareers = careers.filter((c) => {
    if (c.user_id && c.user_id !== userId) return false
    // Se houver flag lógica de ativo ou soft-delete
    if (c.active === false) return false
    return true
  })
  const careerCount = validCareers.length

  // 4. Sessões e Tempos
  let playTimeTotalSeconds = 0
  let playTimeTodaySeconds = 0
  let lastSessionDurationSeconds = 0
  const activeDaysSet = new Set<string>()
  const dailyHistory: Record<string, number> = {}

  const aggregateBreakdown: AccessPeriodBreakdown = {
    morningSeconds: 0,
    afternoonSeconds: 0,
    nightSeconds: 0,
  }

  // Ordena sessões por started_at
  const chronologicalSessions = [...sessions].sort(
    (a, b) => new Date(a.started_at).getTime() - new Date(b.started_at).getTime(),
  )

  for (const sess of chronologicalSessions) {
    const activeSec = Math.max(0, sess.active_seconds || 0)
    playTimeTotalSeconds += activeSec

    // Dia da sessão (conforme started_at ou last_active_at)
    const sessDate = new Date(sess.started_at)
    const dayKey = getLocalDateKey(sessDate)

    if (activeSec > 0) {
      activeDaysSet.add(dayKey)
      dailyHistory[dayKey] = (dailyHistory[dayKey] || 0) + activeSec
    }

    if (dayKey === todayDateKey) {
      playTimeTodaySeconds += activeSec
    }

    // Decomposição por período
    if (sess.period_breakdown) {
      aggregateBreakdown.morningSeconds += sess.period_breakdown.morningSeconds || 0
      aggregateBreakdown.afternoonSeconds += sess.period_breakdown.afternoonSeconds || 0
      aggregateBreakdown.nightSeconds += sess.period_breakdown.nightSeconds || 0
    } else if (sess.started_at && sess.last_active_at && activeSec > 0) {
      // Fallback: calcula sob demanda
      const split = splitIntervalIntoPeriods(
        new Date(sess.started_at),
        new Date(sess.last_active_at),
      )
      aggregateBreakdown.morningSeconds += split.morningSeconds
      aggregateBreakdown.afternoonSeconds += split.afternoonSeconds
      aggregateBreakdown.nightSeconds += split.nightSeconds
    }
  }

  if (chronologicalSessions.length > 0) {
    const lastSess = chronologicalSessions[chronologicalSessions.length - 1]
    lastSessionDurationSeconds = Math.max(0, lastSess.active_seconds || 0)
  }

  const activeDays = activeDaysSet.size
  const averageDailyPlayTimeSeconds =
    activeDays > 0 ? Math.round(playTimeTotalSeconds / activeDays) : 0

  const preferredAccessPeriod = determinePreferredPeriod(aggregateBreakdown)

  return {
    userId,
    userName,
    userEmail,
    role,
    firstAccessAt,
    lastAccessAt,
    careerCount,
    activeDays,
    playTimeTodaySeconds,
    playTimeTotalSeconds,
    averageDailyPlayTimeSeconds,
    lastSessionDurationSeconds,
    preferredAccessPeriod,
    periodBreakdown: aggregateBreakdown,
    dailyHistory,
  }
}

/**
 * Busca as métricas consolidadas de um único usuário.
 * Pode ser consultado pelo próprio usuário ou por SUPERADMIN/admin.
 */
export async function getUserUsageMetrics(userId: string): Promise<UserUsageMetrics> {
  if (!userId) {
    throw new Error('userId obrigatório')
  }

  // 1. Usuário
  const userRec = await pb.collection('users').getOne<Record<string, unknown>>(userId)

  // 2. Logs de acesso
  let accessLogs: Array<{ created: string }> = []
  try {
    accessLogs = await pb.collection('access_log').getFullList<{ created: string }>({
      filter: `user = "${userId}"`,
      fields: 'created',
      sort: 'created',
    })
  } catch (err) {
    console.warn('[userAnalyticsService] Erro ao buscar access_log:', err)
  }

  // 3. Carreiras
  let careers: Array<{ id: string; user_id: string }> = []
  try {
    careers = await pb.collection('careers').getFullList<{ id: string; user_id: string }>({
      filter: `user_id = "${userId}"`,
      fields: 'id,user_id',
    })
  } catch (err) {
    console.warn('[userAnalyticsService] Erro ao buscar careers:', err)
  }

  // 4. Sessões de uso
  let sessions: UserPlaySessionRecord[] = []
  try {
    sessions = await pb.collection('user_play_sessions').getFullList<UserPlaySessionRecord>({
      filter: `user_id = "${userId}"`,
      sort: 'started_at',
    })
  } catch (err) {
    console.warn('[userAnalyticsService] Erro ao buscar user_play_sessions:', err)
  }

  return computeUserUsageMetrics({
    userId,
    userName: String(userRec.name || userRec.email || 'Usuário'),
    userEmail: String(userRec.email || ''),
    role: String(userRec.role || 'PLAYER'),
    userCreated: String(userRec.created || ''),
    lastLoginAt: userRec.last_login_at ? String(userRec.last_login_at) : null,
    accessLogs,
    careers,
    sessions,
  })
}

/**
 * Busca e agrega métricas de TODOS os usuários cadastrados.
 * Restrição de segurança: SUPERADMIN ou ADMIN estrito (Ticket item 23).
 * Implementado de forma otimizada para evitar N+1 (Ticket item 24).
 */
export async function getUsersUsageMetrics(): Promise<UserUsageMetrics[]> {
  const currentAuth = pb.authStore.record as {
    role?: string
    id?: string
    is_disabled?: boolean
  } | null
  if (!isUserAdmin(currentAuth)) {
    throw new Error(
      'Acesso negado. Apenas SUPERADMIN e Administradores podem consultar métricas agregadas.',
    )
  }

  // 1. Busca todos os usuários
  const users = await pb.collection('users').getFullList<Record<string, unknown>>({
    sort: '-created',
  })

  // 2. Busca todas as carreiras agrupadas por user_id (uma única query)
  const careersByUser: Record<string, Array<{ id: string; user_id: string }>> = {}
  try {
    const allCareers = await pb.collection('careers').getFullList<{ id: string; user_id: string }>({
      fields: 'id,user_id',
    })
    for (const c of allCareers) {
      if (c.user_id) {
        if (!careersByUser[c.user_id]) careersByUser[c.user_id] = []
        careersByUser[c.user_id].push(c)
      }
    }
  } catch (err) {
    console.warn('[userAnalyticsService] Erro ao carregar careers para agregação:', err)
  }

  // 3. Busca todas as sessões agrupadas por user_id (uma única query)
  const sessionsByUser: Record<string, UserPlaySessionRecord[]> = {}
  try {
    const allSessions = await pb
      .collection('user_play_sessions')
      .getFullList<UserPlaySessionRecord>({
        sort: 'started_at',
      })
    for (const s of allSessions) {
      if (s.user_id) {
        if (!sessionsByUser[s.user_id]) sessionsByUser[s.user_id] = []
        sessionsByUser[s.user_id].push(s)
      }
    }
  } catch (err) {
    console.warn('[userAnalyticsService] Erro ao carregar user_play_sessions para agregação:', err)
  }

  // 4. Busca logs de acesso consolidados
  const accessLogsByUser: Record<string, Array<{ created: string }>> = {}
  try {
    const allLogs = await pb
      .collection('access_log')
      .getFullList<{ user: string; created: string }>({
        fields: 'user,created',
        sort: 'created',
      })
    for (const l of allLogs) {
      if (l.user) {
        if (!accessLogsByUser[l.user]) accessLogsByUser[l.user] = []
        accessLogsByUser[l.user].push({ created: l.created })
      }
    }
  } catch (err) {
    console.warn('[userAnalyticsService] Erro ao carregar access_log para agregação:', err)
  }

  const todayKey = getLocalDateKey()

  // 5. Compila métricas para cada usuário em memória
  return users.map((u) => {
    const uid = String(u.id)
    return computeUserUsageMetrics({
      userId: uid,
      userName: String(u.name || u.email || 'Usuário'),
      userEmail: String(u.email || ''),
      role: String(u.role || 'PLAYER'),
      userCreated: String(u.created || ''),
      lastLoginAt: u.last_login_at ? String(u.last_login_at) : null,
      accessLogs: accessLogsByUser[uid] || [],
      careers: careersByUser[uid] || [],
      sessions: sessionsByUser[uid] || [],
      todayDateKey: todayKey,
    })
  })
}
