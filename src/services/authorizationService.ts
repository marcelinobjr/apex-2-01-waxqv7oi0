// src/services/authorizationService.ts
// APEX GP Manager 2.0 — ADMIN-SUPERUSER-01: Serviço Centralizado de Autorização & Entitlements
//
// Regras obrigatórias:
// 1. O backend/PocketBase é a autoridade da verdade (user.role).
// 2. Precedência estrita:
//    1) Suspensão: is_disabled = true -> Nega tudo imediatamente.
//    2) SUPERADMIN: Acesso irrestrito a todos os entitlements funcionais e módulos administrativos,
//       independente de plano registrado (pode ter plano FREE que o role prevalece).
//    3) Plano comercial efetivo (PREMIUM, FOUNDER) -> Concede entitlements do plano.
//    4) Entitlements específicos / grants individuais.
//    5) Negação / fallback padrão.
// 3. Proibido checar e-mail na UI para autorização.
// 4. Entitlements funcionais canônicos:
//    - MULTIPLE_CAREERS: criação de mais de 1 carreira (ilimitada para SUPERADMIN, até 5 para PREMIUM)
//    - OFFLINE_MODE: download e cópia de dados locais para modo viagem
//    - ACADEMY_FULL: gerenciamento avançado de Academia de Pilotos
//    - FEEDER_SERIES: acesso e monitoramento de F2 e F3
//    - ADVANCED_MARKET: ferramentas de mercado avançadas da IA
//    - PREMIUM_ANALYTICS: relatórios e telemetria analítica avançada
//    - ADMIN_ACCESS: acesso às rotas /admin e ao namespace administrativo
//    - ADMIN_MANAGE_USERS: gerenciar usuários (suspender, alterar papel, etc.)
//    - ADMIN_MANAGE_CAREERS: visualizar e diagnosticar carreiras de outros usuários
//    - ADMIN_MANAGE_PLANS: conceder e revogar benefícios e planos comerciais
//    - ADMIN_AUDIT_LOGS: consultar histórico de auditoria administrativa

export type FeatureEntitlement =
  | 'MULTIPLE_CAREERS'
  | 'OFFLINE_MODE'
  | 'ACADEMY_FULL'
  | 'FEEDER_SERIES'
  | 'ADVANCED_MARKET'
  | 'PREMIUM_ANALYTICS'
  | 'ADMIN_ACCESS'
  | 'ADMIN_MANAGE_USERS'
  | 'ADMIN_MANAGE_CAREERS'
  | 'ADMIN_MANAGE_PLANS'
  | 'ADMIN_AUDIT_LOGS'

export interface UserAuthProfile {
  id?: string
  email?: string
  role?: string
  is_disabled?: boolean
  plan?: string
}

export const ALL_FUNCTIONAL_ENTITLEMENTS: FeatureEntitlement[] = [
  'MULTIPLE_CAREERS',
  'OFFLINE_MODE',
  'ACADEMY_FULL',
  'FEEDER_SERIES',
  'ADVANCED_MARKET',
  'PREMIUM_ANALYTICS',
  'ADMIN_ACCESS',
  'ADMIN_MANAGE_USERS',
  'ADMIN_MANAGE_CAREERS',
  'ADMIN_MANAGE_PLANS',
  'ADMIN_AUDIT_LOGS',
]

/**
 * Normaliza o papel do usuário:
 * 'SUPERADMIN' -> SUPERADMIN
 * 'admin' -> ADMIN (compatibilidade legada mapeada com privilégios administrativos)
 * 'PLAYER' | 'user' -> PLAYER
 */
export function normalizeUserRole(role?: string): 'SUPERADMIN' | 'ADMIN' | 'PLAYER' {
  if (!role) return 'PLAYER'
  const upper = role.trim().toUpperCase()
  if (upper === 'SUPERADMIN') return 'SUPERADMIN'
  if (upper === 'ADMIN') return 'ADMIN'
  return 'PLAYER'
}

/**
 * Verifica se o usuário tem privilégio administrativo geral (SUPERADMIN ou admin legado).
 */
export function isUserAdmin(user: UserAuthProfile | null | undefined): boolean {
  if (!user || user.is_disabled) return false
  const norm = normalizeUserRole(user.role)
  return norm === 'SUPERADMIN' || norm === 'ADMIN'
}

/**
 * Verifica se o usuário é SUPERADMIN estrito.
 */
export function isUserSuperAdmin(user: UserAuthProfile | null | undefined): boolean {
  if (!user || user.is_disabled) return false
  return normalizeUserRole(user.role) === 'SUPERADMIN'
}

/**
 * Função central de autorização por feature (hasEntitlement).
 *
 * Precedência de avaliação:
 * 1. Suspenso (is_disabled === true) -> false
 * 2. SUPERADMIN -> true para qualquer entitlement válido
 * 3. admin legado -> true para funcionalidades administrativas e padrão
 * 4. Plano comercial (PREMIUM / FOUNDER) -> true para features do plano
 * 5. Fallback padrão por plano FREE
 */
export function hasEntitlement(
  user: UserAuthProfile | null | undefined,
  feature: FeatureEntitlement,
): boolean {
  if (!user) return false

  // 1. Suspensão imediata
  if (user.is_disabled) {
    return false
  }

  const role = normalizeUserRole(user.role)

  // 2. SUPERADMIN tem autoridade irrestrita para qualquer feature
  if (role === 'SUPERADMIN') {
    return true
  }

  // 3. ADMIN legado tem acesso a rotas administrativas e recursos funcionais
  if (role === 'ADMIN') {
    return true
  }

  // Se a feature solicitada for administrativa, PLAYER nunca recebe
  if (
    feature === 'ADMIN_ACCESS' ||
    feature === 'ADMIN_MANAGE_USERS' ||
    feature === 'ADMIN_MANAGE_CAREERS' ||
    feature === 'ADMIN_MANAGE_PLANS' ||
    feature === 'ADMIN_AUDIT_LOGS'
  ) {
    return false
  }

  // 4. Checagem por plano comercial registrado no perfil
  const plan = (user.plan || '').trim().toUpperCase()
  const isPremiumOrFounder = plan === 'PREMIUM' || plan === 'FOUNDER'

  if (isPremiumOrFounder) {
    // Premium tem acesso a todas as features de jogador
    return true
  }

  // 5. Plano FREE
  switch (feature) {
    case 'OFFLINE_MODE':
      return true // Modo viagem básico liberado
    case 'ACADEMY_FULL':
      return true // Academia básica
    case 'FEEDER_SERIES':
      return true // Base de categorias
    case 'MULTIPLE_CAREERS':
      return false // FREE limitado a 1 carreira (controlado pelo backend)
    case 'ADVANCED_MARKET':
      return true
    case 'PREMIUM_ANALYTICS':
      return false
    default:
      return false
  }
}

/**
 * Retorna o limite de carreiras máximo permitido para o usuário.
 * SUPERADMIN tem cota ilimitada (Infinity / 999999).
 */
export function getUserCareerQuota(user: UserAuthProfile | null | undefined): number {
  if (!user || user.is_disabled) return 1
  if (isUserSuperAdmin(user)) return 999999
  if (isUserAdmin(user)) return 999999

  const plan = (user.plan || '').trim().toUpperCase()
  if (plan === 'PREMIUM' || plan === 'FOUNDER') {
    return 5
  }
  return 1
}
