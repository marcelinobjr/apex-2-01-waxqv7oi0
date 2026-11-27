/**
 * Configuração centralizada de limites de carreiras por usuário / plano.
 * APEX-COMMERCIAL-02A: Segurança de Usuários e Controle de Carreiras.
 *
 * Limites comerciais oficiais:
 * - FREE: 1 carreira ativa
 * - PREMIUM: 5 carreiras ativas
 *
 * Importante: Carreiras legadas já criadas acima da cota são 100% preservadas
 * para leitura, gerenciamento e jogo. A cota limita apenas a criação de novas carreiras.
 */

export interface CareerPlanTier {
  planId: string
  name: string
  maxCareers: number
  description: string
}

export const CAREER_PLAN_TIERS: Record<string, CareerPlanTier> = {
  free: {
    planId: 'free',
    name: 'Plano Free',
    maxCareers: 1,
    description: '1 carreira ativa. Ideal para iniciar sua jornada gerencial.',
  },
  premium: {
    planId: 'premium',
    name: 'Plano Premium',
    maxCareers: 5,
    description: 'Até 5 carreiras simultâneas para explorar diferentes universos e desafios.',
  },
}

/**
 * Ponto único que resolve o limite máximo de novas carreiras permitidas para o usuário.
 * O padrão é FREE (1 carreira). Usuários Premium possuem cota de 5.
 */
export function getMaxCareersAllowed(userPlanOrRole?: string): number {
  if (!userPlanOrRole) return CAREER_PLAN_TIERS.free.maxCareers

  const normalized = userPlanOrRole.toLowerCase().trim()
  if (normalized === 'superadmin' || normalized === 'admin') {
    return 999999 // Ilimitado para SUPERADMIN
  }
  if (normalized === 'premium' || normalized === 'founder') {
    return CAREER_PLAN_TIERS.premium.maxCareers
  }

  return CAREER_PLAN_TIERS.free.maxCareers
}

/**
 * Verifica se o usuário atingiu ou ultrapassou o limite de carreiras ativas para criação.
 */
export function hasReachedCareerLimit(
  currentCareersCount: number,
  userPlanOrRole?: string,
): boolean {
  const allowed = getMaxCareersAllowed(userPlanOrRole)
  return currentCareersCount >= allowed
}

/**
 * Resolve a cota de carreiras assincronamente consultando o plano efetivo no servidor.
 */
export async function resolveUserCareerQuota(userId: string): Promise<number> {
  if (!userId) return CAREER_PLAN_TIERS.free.maxCareers
  try {
    const { resolveUserEffectiveBenefit } = await import('@/services/commercialPlanService')
    const benefit = await resolveUserEffectiveBenefit(userId)
    return benefit.maxCareers
  } catch {
    return CAREER_PLAN_TIERS.free.maxCareers
  }
}
