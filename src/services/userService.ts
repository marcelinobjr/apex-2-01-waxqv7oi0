import pb from '@/lib/pocketbase/client'

export type UserRole = 'SUPERADMIN' | 'PLAYER' | 'admin' | 'user'
export type AccessEventType = 'LOGIN' | 'LOGOUT' | 'SIGNUP'

export interface UserRecord {
  id: string
  email: string
  name: string
  avatar?: string
  role: UserRole
  last_login_at?: string
  is_disabled?: boolean
  created: string
  updated: string
  careersCount?: number
}

export interface AccessLogRecord {
  id: string
  user: string
  event: AccessEventType
  ip?: string
  user_agent?: string
  created: string
  updated: string
  expand?: {
    user?: UserRecord
  }
}

export interface AccessLogStats {
  totalUsers: number
  newUsersLast7Days: number
  newUsersLast30Days: number
  accessLast24Hours: number
  accessLast7Days: number
  usersWithoutLogin30Days: number
  dailyAccess: Array<{
    date: string // YYYY-MM-DD
    label: string // DD/MM
    count: number
  }>
}

/**
 * Registra um evento de acesso em access_log e atualiza last_login_at no usuário caso seja LOGIN.
 * Projetado para ser NÃO bloqueante e nunca derrubar a autenticação.
 */
export async function recordAccessLog(userId: string, event: AccessEventType): Promise<void> {
  if (!userId) return

  try {
    // 1. Grava no access_log
    const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : ''
    await pb.collection('access_log').create({
      user: userId,
      event,
      user_agent: userAgent ? userAgent.slice(0, 250) : '',
    })
  } catch (err) {
    console.warn('[accessLogService] Falha ao gravar access_log (não bloqueante):', err)
  }

  // 2. Se for LOGIN, grava last_login_at no próprio usuário
  if (event === 'LOGIN') {
    try {
      const nowIso = new Date().toISOString()
      await pb.collection('users').update(userId, {
        last_login_at: nowIso,
      })
    } catch (err) {
      console.warn('[accessLogService] Falha ao atualizar last_login_at (não bloqueante):', err)
    }
  }
}

/**
 * Busca a lista completa de usuários com a contagem de carreiras para cada um.
 * Somente executável por administradores.
 */
export async function listAdminUsers(): Promise<UserRecord[]> {
  try {
    // 1. Usuários
    const rawUsers = await pb.collection('users').getFullList<Record<string, unknown>>({
      sort: '-created',
    })

    // 2. Contagem de carreiras agrupadas por user_id
    const careerCountsByUser: Record<string, number> = {}
    try {
      const allCareers = await pb.collection('careers').getFullList<{ user_id: string }>({
        fields: 'id,user_id',
      })
      for (const c of allCareers) {
        if (c.user_id) {
          careerCountsByUser[c.user_id] = (careerCountsByUser[c.user_id] || 0) + 1
        }
      }
    } catch (err) {
      console.warn('[userService] Não foi possível obter contagem de carreiras:', err)
    }

    return rawUsers.map((u) => {
      let roleVal: UserRole = 'PLAYER'
      const rawRole = String(u.role ?? '')
      if (rawRole === 'SUPERADMIN') roleVal = 'SUPERADMIN'
      else if (rawRole === 'admin') roleVal = 'admin'
      else if (rawRole === 'PLAYER') roleVal = 'PLAYER'
      else roleVal = 'user'

      return {
        id: String(u.id ?? ''),
        email: String(u.email ?? ''),
        name: String(u.name || u.email || 'Manager'),
        avatar: u.avatar ? String(u.avatar) : undefined,
        role: roleVal,
        last_login_at: u.last_login_at ? String(u.last_login_at) : undefined,
        is_disabled: Boolean(u.is_disabled),
        created: String(u.created ?? ''),
        updated: String(u.updated ?? ''),
        careersCount: careerCountsByUser[String(u.id)] || 0,
      }
    })
  } catch (err) {
    console.error('[userService] Erro ao listar usuários para o admin:', err)
    throw err
  }
}

/**
 * Atualiza o papel de um usuário (admin <-> user).
 * Impede remover o papel de si próprio se a chamada for para o mesmo usuário logado.
 */
export async function updateUserRole(
  targetUserId: string,
  newRole: UserRole,
  currentAdminId: string,
  currentAdminRole?: string,
): Promise<void> {
  if (targetUserId === currentAdminId) {
    throw new Error('Não é permitido alterar seus próprios privilégios de Administrador.')
  }
  await pb.collection('users').update(targetUserId, {
    role: newRole,
  })
}

/**
 * Alterna a ativação/desativação do acesso de um usuário.
 */
export async function toggleUserDisabled(
  targetUserId: string,
  isDisabled: boolean,
  currentAdminId: string,
): Promise<void> {
  if (targetUserId === currentAdminId && isDisabled) {
    throw new Error('Você não pode desativar seu próprio acesso de Administrador.')
  }
  await pb.collection('users').update(targetUserId, {
    is_disabled: isDisabled,
  })
}

/**
 * Carrega histórico recente de access_log e compila as estatísticas para o painel ADM.
 */
export async function getAccessLogStats(usersList: UserRecord[]): Promise<AccessLogStats> {
  const now = new Date()
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000)
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)

  // Estatísticas a partir dos usuários
  const totalUsers = usersList.length
  let newUsersLast7Days = 0
  let newUsersLast30Days = 0
  let usersWithoutLogin30Days = 0

  for (const u of usersList) {
    const createdDate = new Date(u.created)
    if (createdDate >= sevenDaysAgo) newUsersLast7Days++
    if (createdDate >= thirtyDaysAgo) newUsersLast30Days++

    if (u.last_login_at) {
      const lastLoginDate = new Date(u.last_login_at)
      if (lastLoginDate < thirtyDaysAgo) {
        usersWithoutLogin30Days++
      }
    } else {
      // Usuário nunca logou ou criado há mais de 30 dias
      if (createdDate < thirtyDaysAgo) {
        usersWithoutLogin30Days++
      }
    }
  }

  // Estatísticas de access_log (últimos 30 dias)
  let accessLast24Hours = 0
  let accessLast7Days = 0

  // Mapa diário para os últimos 30 dias
  const dailyMap: Record<string, number> = {}
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000)
    const key = d.toISOString().slice(0, 10)
    dailyMap[key] = 0
  }

  try {
    const filter30Days = `created >= "${thirtyDaysAgo.toISOString().replace('T', ' ').slice(0, 19)}"`
    const logs = await pb.collection('access_log').getFullList<AccessLogRecord>({
      filter: filter30Days,
      sort: '-created',
    })

    for (const log of logs) {
      const logDate = new Date(log.created)
      if (logDate >= oneDayAgo) accessLast24Hours++
      if (logDate >= sevenDaysAgo) accessLast7Days++

      const dayKey = log.created.slice(0, 10)
      if (dailyMap[dayKey] !== undefined) {
        dailyMap[dayKey]++
      }
    }
  } catch (err) {
    console.warn('[accessLogService] Falha ao consultar access_log para métricas:', err)
  }

  const dailyAccess = Object.entries(dailyMap).map(([date, count]) => {
    const parts = date.split('-')
    const label = `${parts[2]}/${parts[1]}`
    return { date, label, count }
  })

  return {
    totalUsers,
    newUsersLast7Days,
    newUsersLast30Days,
    accessLast24Hours,
    accessLast7Days,
    usersWithoutLogin30Days,
    dailyAccess,
  }
}
