/**
 * src/services/commercialPlanService.ts
 *
 * APEX GP Manager 2.0 — APEX-COMMERCIAL-02B
 * Serviço Canônico de Planos Comerciais, Concessões Administrativas e Benefícios Efetivos.
 *
 * SEPARAÇÃO RIGOROSA DAS DIMENSÕES COMERCIAIS:
 * 1. Plano comercial (produto ofertado): FREE, PREMIUM, FOUNDER
 * 2. Modalidade: Mensal, Anual, Promocional
 * 3. Benefício efetivo: Direitos e cotas calculados no servidor (FREE=1, PREMIUM=5, etc.)
 * 4. Concessão: Autorização administrativa gratuita (sem cartão, sem cobrança, sem receita fictícia)
 * 5. Função administrativa: Perfil de acesso (admin vs user) — NUNCA alterada por planos
 */

import pb from '@/lib/pocketbase/client'

export type CommercialPlanCode = 'FREE' | 'PREMIUM' | 'FOUNDER'

export type BenefitType = 'PREMIUM_COMPLETE' | 'PREMIUM_FOUNDER' | 'PREMIUM_BETA_TESTER'

export type GrantOriginReason =
  | 'BETA_TESTER'
  | 'COURTESY'
  | 'MARKETING'
  | 'PARTNERSHIP'
  | 'FOUNDER'
  | 'INTERNAL_TEST'
  | 'OTHER'

export type GrantStatus = 'ACTIVE' | 'REVOKED' | 'EXPIRED'

export interface CommercialPlan {
  id: string
  code: CommercialPlanCode
  name: string
  description?: string
  monthly_price_brl?: number
  annual_price_brl?: number
  max_careers: number
  features: string[]
  is_active: boolean
  sort_order?: number
}

export interface AdministrativeGrant {
  id: string
  user_id: string
  benefit_type: BenefitType
  target_plan: CommercialPlanCode
  origin_reason: GrantOriginReason
  origin_description?: string
  starts_at: string // ISO date
  expires_at?: string // ISO date (null se has_no_expiration)
  has_no_expiration?: boolean
  status: GrantStatus
  granted_by?: string
  granted_by_name?: string
  revoked_at?: string
  revoked_by?: string
  revocation_reason?: string
  admin_notes?: string
  idempotency_key?: string
  billing_ref?: string
  metadata?: Record<string, unknown>
  created: string
  updated: string
}

export interface GrantAuditLog {
  id: string
  grant_id?: string
  user_id: string
  action: 'GRANT' | 'EXTEND' | 'RENEW' | 'REVOKE' | 'EXPIRE_SYNC'
  performed_by?: string
  performed_by_name?: string
  previous_state?: Record<string, unknown>
  new_state?: Record<string, unknown>
  reason?: string
  ip?: string
  created: string
}

export interface UserEffectiveBenefit {
  userId: string
  effectivePlan: CommercialPlanCode
  maxCareers: number
  activeGrantsCount: number
  hasActiveCourtesy: boolean
  courtesyDetails?: {
    grantId: string
    benefitType: BenefitType
    originReason: GrantOriginReason
    startsAt: string
    expiresAt?: string
    hasNoExpiration: boolean
    grantedByName?: string
    adminNotes?: string
  }
  // Se possui assinatura paga em user_entitlements
  hasPaidSubscription: boolean
  paidPlanDetails?: {
    plan: CommercialPlanCode
    expiresAt?: string
  }
  // Mensagem amigável para a Área do Jogador
  playerNotice: string
  isBetaTester: boolean
  isFounder: boolean
}

export interface GrantBenefitInput {
  userId: string
  benefitType: BenefitType
  originReason: GrantOriginReason
  originDescription?: string
  durationDays: number | 'unlimited' // 7, 14, 30, 90, 180, 365 ou unlimited
  startsAtIso?: string
  customExpiresAtIso?: string
  adminNotes?: string
  adminUserId: string
  adminUserName: string
  idempotencyKey?: string
}

/**
 * Catálogo padrão estático caso a rede ou banco esteja inacessível
 */
export const DEFAULT_COMMERCIAL_PLANS: CommercialPlan[] = [
  {
    id: 'plan_free',
    code: 'FREE',
    name: 'APEX Free',
    description: 'Comece sua carreira e construa sua história no automobilismo.',
    monthly_price_brl: 0,
    annual_price_brl: 0,
    max_careers: 1,
    features: [
      '1 carreira ativa para novas criações',
      'Temporadas ilimitadas e salvamento contínuo',
      'Universo oficial padrão com todas as 33 equipes',
      'Gestão integral de equipe, pilotos e contratos',
      'Academia de pilotos e categorias de base (F2/F3)',
      'P&D, fábrica, túnel de vento e infraestrutura',
      'Controle financeiro, teto de gastos e patrocinadores',
      'Treinos Livres, Qualificação, Sprint e GP completo',
      'Estratégias de corrida, rádios e telemetria',
    ],
    is_active: true,
    sort_order: 1,
  },
  {
    id: 'plan_premium',
    code: 'PREMIUM',
    name: 'APEX Premium',
    description: 'Crie seu próprio universo e tenha liberdade para viver diferentes carreiras.',
    monthly_price_brl: 12.9,
    annual_price_brl: 99.9,
    max_careers: 5,
    features: [
      'Todos os recursos do plano Free',
      'Até 5 carreiras ativas simultâneas',
      'Criação de universos personalizados',
      'Renomeação de equipes e pilotos',
      'Escolha de equipes participantes e distribuição de pilotos',
      'Calendário e formatos de fim de semana customizados',
      'Personalização visual do universo',
      'Ajuste de força técnica inicial dentro dos limites esportivos',
      'Cenários alternativos e futuros pilotos históricos',
    ],
    is_active: true,
    sort_order: 2,
  },
  {
    id: 'plan_founder',
    code: 'FOUNDER',
    name: 'Oferta Fundador',
    description:
      'Oferta especial de lançamento para apoiadores do primeiro ano do APEX GP Manager.',
    monthly_price_brl: 0,
    annual_price_brl: 79.9,
    max_careers: 5,
    features: [
      'Todos os benefícios funcionais do plano Premium anual',
      'Até 5 carreiras ativas simultâneas',
      'Preço promocional exclusivo de R$ 79,90 no primeiro ano',
      'Identificação especial de Fundador em campanhas futuras',
      'Mesmo motor esportivo sem vantagens injustas de desempenho',
    ],
    is_active: true,
    sort_order: 3,
  },
]

/**
 * Busca o catálogo de planos comerciais em commercial_plans.
 */
export async function listCommercialPlans(): Promise<CommercialPlan[]> {
  try {
    const records = await pb.collection('commercial_plans').getFullList<Record<string, unknown>>({
      sort: 'sort_order',
      filter: 'is_active = true',
    })
    if (!records.length) return DEFAULT_COMMERCIAL_PLANS
    return records.map((r) => ({
      id: String(r.id),
      code: (r.code as CommercialPlanCode) || 'FREE',
      name: String(r.name || ''),
      description: r.description ? String(r.description) : undefined,
      monthly_price_brl: Number(r.monthly_price_brl ?? 0),
      annual_price_brl: Number(r.annual_price_brl ?? 0),
      max_careers: Number(r.max_careers ?? 1),
      features: Array.isArray(r.features) ? r.features.map(String) : [],
      is_active: Boolean(r.is_active),
      sort_order: Number(r.sort_order ?? 0),
    }))
  } catch (err) {
    console.warn('[commercialPlanService] Falha ao carregar commercial_plans, usando padrão:', err)
    return DEFAULT_COMMERCIAL_PLANS
  }
}

/**
 * Calcula o benefício efetivo do usuário consultando o servidor (administrative_grants e user_entitlements).
 * Resolve expirações em UTC e nunca dá privilégio administrativo.
 */
export async function resolveUserEffectiveBenefit(userId: string): Promise<UserEffectiveBenefit> {
  if (!userId) {
    return {
      userId: '',
      effectivePlan: 'FREE',
      maxCareers: 1,
      activeGrantsCount: 0,
      hasActiveCourtesy: false,
      hasPaidSubscription: false,
      playerNotice: 'Plano Free ativo. 1 carreira para criar.',
      isBetaTester: false,
      isFounder: false,
    }
  }

  const nowIso = new Date().toISOString()
  let effectivePlan: CommercialPlanCode = 'FREE'
  let maxCareers = 1
  let activeGrantsCount = 0
  let activeCourtesy: AdministrativeGrant | null = null
  let isBetaTester = false
  let isFounder = false

  // 1. Consultar administrative_grants do usuário
  try {
    const grants = await pb.collection('administrative_grants').getFullList<AdministrativeGrant>({
      filter: `user_id = "${userId}" && status = "ACTIVE"`,
      sort: '-created',
    })

    for (const g of grants) {
      const startsAt = g.starts_at
      const expiresAt = g.expires_at
      const hasNoExp = Boolean(g.has_no_expiration)

      // Se ainda não começou (data futura), ignorar na vigência atual
      if (startsAt && startsAt > nowIso) continue

      // Se venceu e não é vitalício/sem vencimento, está expirado
      if (!hasNoExp && expiresAt && expiresAt < nowIso) continue

      activeGrantsCount++
      if (!activeCourtesy) {
        activeCourtesy = g
      }

      if (g.target_plan === 'PREMIUM' || g.target_plan === 'FOUNDER') {
        effectivePlan = 'PREMIUM'
        maxCareers = 5
      }

      if (g.benefit_type === 'PREMIUM_BETA_TESTER' || g.origin_reason === 'BETA_TESTER') {
        isBetaTester = true
      }
      if (g.benefit_type === 'PREMIUM_FOUNDER' || g.origin_reason === 'FOUNDER') {
        isFounder = true
      }
    }
  } catch (err) {
    console.warn('[commercialPlanService] Erro ao consultar administrative_grants:', err)
  }

  // 2. Consultar user_entitlements (assinaturas pagas ou entitlements canônicos do 02A)
  let hasPaidSubscription = false
  let paidPlanDetails: { plan: CommercialPlanCode; expiresAt?: string } | undefined

  try {
    const entitlements = await pb
      .collection('user_entitlements')
      .getFullList<Record<string, unknown>>({
        filter: `user_id = "${userId}" && status = "ACTIVE"`,
        sort: '-created',
      })

    for (const ent of entitlements) {
      const expiresAt = ent.expires_at ? String(ent.expires_at) : undefined
      if (expiresAt && expiresAt < nowIso) continue

      const plan = (ent.plan as CommercialPlanCode) || 'FREE'
      if (plan === 'PREMIUM' || plan === 'FOUNDER') {
        effectivePlan = 'PREMIUM'
        maxCareers = 5
        hasPaidSubscription = true
        paidPlanDetails = { plan, expiresAt }
      }
      const expCareers = Number(ent.max_careers)
      if (expCareers > maxCareers) maxCareers = expCareers
    }
  } catch (err) {
    console.warn('[commercialPlanService] Erro ao consultar user_entitlements:', err)
  }

  // 3. Montar mensagem oficial para o jogador
  let playerNotice = 'Você está utilizando o plano APEX Free (1 carreira ativa).'

  if (activeCourtesy) {
    const formattedDate = activeCourtesy.has_no_expiration
      ? 'Acesso sem data de vencimento estipulada'
      : activeCourtesy.expires_at
        ? new Date(activeCourtesy.expires_at).toLocaleDateString('pt-BR', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
          })
        : 'sem data de vencimento'

    if (activeCourtesy.benefit_type === 'PREMIUM_BETA_TESTER') {
      playerNotice = `Você recebeu acesso Premium para participar dos testes do APEX (${formattedDate}).`
    } else if (activeCourtesy.benefit_type === 'PREMIUM_FOUNDER') {
      playerNotice = `Acesso Promocional Fundador ativo (${formattedDate}) concedido administrativamente.`
    } else {
      playerNotice = `Você recebeu acesso Premium de cortesia até ${formattedDate}.`
    }
  } else if (hasPaidSubscription) {
    playerNotice = 'Assinatura Premium ativa. Até 5 carreiras e todos os recursos liberados.'
  }

  return {
    userId,
    effectivePlan,
    maxCareers,
    activeGrantsCount,
    hasActiveCourtesy: Boolean(activeCourtesy),
    courtesyDetails: activeCourtesy
      ? {
          grantId: activeCourtesy.id,
          benefitType: activeCourtesy.benefit_type,
          originReason: activeCourtesy.origin_reason,
          startsAt: activeCourtesy.starts_at,
          expiresAt: activeCourtesy.expires_at,
          hasNoExpiration: Boolean(activeCourtesy.has_no_expiration),
          grantedByName: activeCourtesy.granted_by_name,
          adminNotes: activeCourtesy.admin_notes,
        }
      : undefined,
    hasPaidSubscription,
    paidPlanDetails,
    playerNotice,
    isBetaTester,
    isFounder,
  }
}

/**
 * Concede um benefício administrativo gratuito para um usuário (Apenas Administrador).
 * IDEMPOTÊNCIA: se receber idempotencyKey repetida, reutiliza o registro existente sem duplicar.
 */
export async function grantAdministrativeBenefit(
  input: GrantBenefitInput,
): Promise<AdministrativeGrant> {
  const {
    userId,
    benefitType,
    originReason,
    originDescription,
    durationDays,
    startsAtIso,
    customExpiresAtIso,
    adminNotes,
    adminUserId,
    adminUserName,
    idempotencyKey,
  } = input

  if (!userId) throw new Error('ID do usuário é obrigatório.')
  if (!adminUserId) throw new Error('Identificação do administrador é obrigatória.')

  // Idempotência preventiva: se idempotencyKey foi informada e já existe, retorna o existente
  if (idempotencyKey) {
    try {
      const existing = await pb
        .collection('administrative_grants')
        .getFirstListItem<AdministrativeGrant>(`idempotency_key = "${idempotencyKey}"`)
      if (existing) {
        return existing
      }
    } catch {
      /* intentionally ignored */
    }
  }

  const now = new Date()
  const startsAt = startsAtIso ? new Date(startsAtIso) : now
  let expiresAt: Date | null = null
  let hasNoExpiration = false

  if (durationDays === 'unlimited') {
    hasNoExpiration = true
    expiresAt = null
    if (!adminNotes || adminNotes.trim().length < 5) {
      throw new Error(
        'Concessões sem vencimento exigem justificativa e observação administrativa obrigatória (mínimo 5 caracteres).',
      )
    }
  } else if (customExpiresAtIso) {
    expiresAt = new Date(customExpiresAtIso)
    if (expiresAt.getTime() <= startsAt.getTime()) {
      throw new Error('A data de vencimento deve ser posterior à data de início.')
    }
  } else {
    expiresAt = new Date(startsAt.getTime() + durationDays * 24 * 60 * 60 * 1000)
  }

  const targetPlan: CommercialPlanCode = benefitType === 'PREMIUM_FOUNDER' ? 'FOUNDER' : 'PREMIUM'

  // Gravar registro na coleção administrative_grants
  const grantRecord = await pb.collection('administrative_grants').create<AdministrativeGrant>({
    user_id: userId,
    benefit_type: benefitType,
    target_plan: targetPlan,
    origin_reason: originReason,
    origin_description: originDescription || '',
    starts_at: startsAt.toISOString(),
    expires_at: expiresAt ? expiresAt.toISOString() : null,
    has_no_expiration: hasNoExpiration,
    status: 'ACTIVE',
    granted_by: adminUserId,
    granted_by_name: adminUserName || 'Administrador',
    admin_notes: adminNotes || '',
    idempotency_key: idempotencyKey || '',
    billing_ref: '', // Sempre vazio em cortesia
    metadata: {
      granted_at_utc: now.toISOString(),
      duration_days: durationDays,
      is_free_courtesy: true,
    },
  })

  // Sincronizar/Atualizar também em user_entitlements para que o ecossistema canônico
  // de cota (0039 + hook) e futuros checkouts reconheçam o benefício imediatamente
  try {
    const existingEntitlements = await pb.collection('user_entitlements').getFullList({
      filter: `user_id = "${userId}"`,
    })

    const entData = {
      user_id: userId,
      plan: targetPlan,
      status: 'ACTIVE',
      max_careers: 5,
      expires_at: expiresAt ? expiresAt.toISOString() : null,
      metadata: {
        source: 'administrative_grant',
        grant_id: grantRecord.id,
        benefit_type: benefitType,
        has_no_expiration: hasNoExpiration,
      },
    }

    if (existingEntitlements.length > 0) {
      // Atualiza o primeiro registro
      await pb.collection('user_entitlements').update(existingEntitlements[0].id, entData)
    } else {
      await pb.collection('user_entitlements').create(entData)
    }
  } catch (err) {
    console.warn('[commercialPlanService] Aviso ao sincronizar user_entitlements:', err)
  }

  // Registrar auditoria
  try {
    await pb.collection('grant_audit_logs').create<GrantAuditLog>({
      grant_id: grantRecord.id,
      user_id: userId,
      action: 'GRANT',
      performed_by: adminUserId,
      performed_by_name: adminUserName,
      new_state: {
        grant_id: grantRecord.id,
        benefit_type: benefitType,
        target_plan: targetPlan,
        origin_reason: originReason,
        starts_at: startsAt.toISOString(),
        expires_at: expiresAt ? expiresAt.toISOString() : null,
        has_no_expiration: hasNoExpiration,
      },
      reason: adminNotes || originReason,
    })
  } catch (err) {
    console.warn('[commercialPlanService] Aviso ao gravar grant_audit_logs:', err)
  }

  // Gravar no log de auditoria administrativa geral (ADMIN-SUPERUSER-01)
  try {
    const adminRec = pb.authStore.record
    await pb.collection('admin_audit_logs').create({
      admin_id: adminUserId,
      admin_email: adminRec?.email || '',
      action: 'MANUAL_PREMIUM_GRANT',
      target_user_id: userId,
      reason: adminNotes || originReason || 'Concessão manual de plano comercial',
      after_state: {
        target_plan: targetPlan,
        benefit_type: benefitType,
        duration_days: durationDays,
        has_no_expiration: hasNoExpiration,
      },
    })
  } catch (auditErr) {
    console.warn('[commercialPlanService] Falha ao registrar admin_audit_logs:', auditErr)
  }

  return grantRecord
}

/**
 * Renova um benefício existente adicionando dias a partir de hoje ou da data de vencimento atual.
 */
export async function renewAdministrativeGrant(
  grantId: string,
  addDays: number,
  adminUserId: string,
  adminUserName: string,
  reason?: string,
): Promise<AdministrativeGrant> {
  const current = await pb.collection('administrative_grants').getOne<AdministrativeGrant>(grantId)

  const now = new Date()
  let baseDate = now
  if (current.expires_at) {
    const currentExp = new Date(current.expires_at)
    if (currentExp.getTime() > now.getTime()) {
      baseDate = currentExp // Se ainda não venceu, adiciona ao final
    }
  }

  const newExpiresAt = new Date(baseDate.getTime() + addDays * 24 * 60 * 60 * 1000)

  const updated = await pb
    .collection('administrative_grants')
    .update<AdministrativeGrant>(grantId, {
      expires_at: newExpiresAt.toISOString(),
      status: 'ACTIVE',
      has_no_expiration: false,
      admin_notes: `${current.admin_notes || ''}\n[Renovado em ${now.toISOString()} por ${adminUserName}: +${addDays}d]`,
    })

  // Sincronizar user_entitlements
  try {
    const userEnts = await pb.collection('user_entitlements').getFullList({
      filter: `user_id = "${current.user_id}"`,
    })
    if (userEnts.length > 0) {
      await pb.collection('user_entitlements').update(userEnts[0].id, {
        status: 'ACTIVE',
        plan: current.target_plan,
        max_careers: 5,
        expires_at: newExpiresAt.toISOString(),
      })
    }
  } catch {
    /* intentionally ignored */
  }

  // Auditoria
  try {
    await pb.collection('grant_audit_logs').create<GrantAuditLog>({
      grant_id: grantId,
      user_id: current.user_id,
      action: 'RENEW',
      performed_by: adminUserId,
      performed_by_name: adminUserName,
      previous_state: { expires_at: current.expires_at, status: current.status },
      new_state: { expires_at: newExpiresAt.toISOString(), status: 'ACTIVE' },
      reason: reason || `Renovação por +${addDays} dias`,
    })
  } catch {
    /* intentionally ignored */
  }

  return updated
}

/**
 * Estende a validade de uma concessão para uma nova data de vencimento específica.
 */
export async function extendAdministrativeGrant(
  grantId: string,
  newExpiresAtIso: string | 'unlimited',
  adminUserId: string,
  adminUserName: string,
  reason?: string,
): Promise<AdministrativeGrant> {
  const current = await pb.collection('administrative_grants').getOne<AdministrativeGrant>(grantId)

  let expiresAt: string | null = null
  let hasNoExpiration = false

  if (newExpiresAtIso === 'unlimited') {
    hasNoExpiration = true
    expiresAt = null
  } else {
    expiresAt = new Date(newExpiresAtIso).toISOString()
  }

  const updated = await pb
    .collection('administrative_grants')
    .update<AdministrativeGrant>(grantId, {
      expires_at: expiresAt,
      has_no_expiration: hasNoExpiration,
      status: 'ACTIVE',
      admin_notes: `${current.admin_notes || ''}\n[Validade alterada em ${new Date().toISOString()} por ${adminUserName}]`,
    })

  // Sincronizar user_entitlements
  try {
    const userEnts = await pb.collection('user_entitlements').getFullList({
      filter: `user_id = "${current.user_id}"`,
    })
    if (userEnts.length > 0) {
      await pb.collection('user_entitlements').update(userEnts[0].id, {
        status: 'ACTIVE',
        expires_at: expiresAt,
      })
    }
  } catch {
    /* intentionally ignored */
  }

  // Auditoria
  try {
    await pb.collection('grant_audit_logs').create<GrantAuditLog>({
      grant_id: grantId,
      user_id: current.user_id,
      action: 'EXTEND',
      performed_by: adminUserId,
      performed_by_name: adminUserName,
      previous_state: {
        expires_at: current.expires_at,
        has_no_expiration: current.has_no_expiration,
      },
      new_state: { expires_at: expiresAt, has_no_expiration: hasNoExpiration },
      reason: reason || 'Extensão de validade',
    })
  } catch {
    /* intentionally ignored */
  }

  return updated
}

/**
 * Revoga imediatamente uma concessão administrativa (com justificativa obrigatória).
 * Efeito imediato: marca a concessão como REVOKED. Preserva dados e outras concessões ou assinaturas ativas.
 */
export async function revokeAdministrativeGrant(
  grantId: string,
  revocationReason: string,
  adminUserId: string,
  adminUserName: string,
): Promise<AdministrativeGrant> {
  if (!revocationReason || revocationReason.trim().length < 3) {
    throw new Error('Justificativa para revogação é obrigatória (mínimo 3 caracteres).')
  }

  const current = await pb.collection('administrative_grants').getOne<AdministrativeGrant>(grantId)

  const nowIso = new Date().toISOString()
  const updated = await pb
    .collection('administrative_grants')
    .update<AdministrativeGrant>(grantId, {
      status: 'REVOKED',
      revoked_at: nowIso,
      revoked_by: adminUserId,
      revocation_reason: revocationReason,
      admin_notes: `${current.admin_notes || ''}\n[Revogado em ${nowIso} por ${adminUserName}: ${revocationReason}]`,
    })

  // Verificar se o usuário ainda possui OUTRA concessão ativa ou assinatura válida
  // antes de retornar os direitos ao Free em user_entitlements
  try {
    const remainingGrants = await pb.collection('administrative_grants').getFullList({
      filter: `user_id = "${current.user_id}" && status = "ACTIVE" && id != "${grantId}"`,
    })

    const hasOtherActiveGrant = remainingGrants.some((g) => {
      const hasNoExp = Boolean(g.has_no_expiration)
      const exp = g.expires_at ? String(g.expires_at) : null
      return hasNoExp || (exp && exp >= nowIso)
    })

    if (!hasOtherActiveGrant) {
      // Reverter user_entitlements para FREE (preservando o registro de cota com max_careers 1)
      const userEnts = await pb.collection('user_entitlements').getFullList({
        filter: `user_id = "${current.user_id}"`,
      })
      if (userEnts.length > 0) {
        await pb.collection('user_entitlements').update(userEnts[0].id, {
          plan: 'FREE',
          max_careers: 1,
          status: 'ACTIVE',
          expires_at: null,
          metadata: { reverted_after_revocation: true, revoked_grant_id: grantId },
        })
      }
    }
  } catch (err) {
    console.warn('[commercialPlanService] Erro ao recalcular cota pós-revogação:', err)
  }

  // Registrar auditoria
  try {
    await pb.collection('grant_audit_logs').create<GrantAuditLog>({
      grant_id: grantId,
      user_id: current.user_id,
      action: 'REVOKE',
      performed_by: adminUserId,
      performed_by_name: adminUserName,
      previous_state: { status: current.status },
      new_state: { status: 'REVOKED', revoked_at: nowIso },
      reason: revocationReason,
    })
  } catch {
    /* intentionally ignored */
  }

  return updated
}

/**
 * Lista todo o histórico de concessões de um usuário específico ou geral.
 */
export async function listUserGrants(userId?: string): Promise<AdministrativeGrant[]> {
  try {
    const filter = userId ? `user_id = "${userId}"` : ''
    return await pb.collection('administrative_grants').getFullList<AdministrativeGrant>({
      filter,
      sort: '-created',
    })
  } catch (err) {
    console.error('[commercialPlanService] Erro ao listar concessões:', err)
    return []
  }
}

/**
 * Lista logs de auditoria de benefícios.
 */
export async function listGrantAuditLogs(userId?: string): Promise<GrantAuditLog[]> {
  try {
    const filter = userId ? `user_id = "${userId}"` : ''
    return await pb.collection('grant_audit_logs').getFullList<GrantAuditLog>({
      filter,
      sort: '-created',
      limit: 100,
    })
  } catch (err) {
    console.error('[commercialPlanService] Erro ao listar auditoria:', err)
    return []
  }
}

/**
 * Estatísticas e Indicadores Comerciais Reais para o Painel Administrativo.
 * Apenas valores reais — benefícios gratuitos NUNCA geram receita fictícia.
 */
export interface CommercialAdminDashboardMetrics {
  totalUsers: number
  freeUsers: number
  premiumUsers: number
  courtesyPremiumUsers: number
  betaTesterUsers: number
  founderUsers: number
  activeGrantsCount: number
  expiringIn7DaysCount: number
  expiredGrantsCount: number
  revokedGrantsCount: number
  newSignupsLast7Days: number
  activeUsers30Days: number
  // Receita REAL (R$ 0,00 até integração com gateway)
  realRevenueBrl: number
  isFinancialGatewayIntegrated: boolean
}

export async function getCommercialAdminMetrics(
  usersList: Array<{ id: string; created: string; last_login_at?: string }>,
): Promise<CommercialAdminDashboardMetrics> {
  const now = new Date()
  const sevenDaysFromNow = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
  const nowIso = now.toISOString()
  const sevenDaysIso = sevenDaysFromNow.toISOString()

  let activeGrantsCount = 0
  let expiringIn7DaysCount = 0
  let expiredGrantsCount = 0
  let revokedGrantsCount = 0
  let courtesyPremiumUsersSet = new Set<string>()
  let betaTesterUsersSet = new Set<string>()
  let founderUsersSet = new Set<string>()
  let allActivePremiumUsersSet = new Set<string>()

  try {
    const allGrants = await pb
      .collection('administrative_grants')
      .getFullList<AdministrativeGrant>()

    for (const g of allGrants) {
      if (g.status === 'REVOKED') {
        revokedGrantsCount++
        continue
      }

      const hasNoExp = Boolean(g.has_no_expiration)
      const exp = g.expires_at

      const isExpired = !hasNoExp && exp && exp < nowIso
      if (isExpired) {
        expiredGrantsCount++
        continue
      }

      // Concessão ativa vigente
      activeGrantsCount++
      courtesyPremiumUsersSet.add(g.user_id)
      allActivePremiumUsersSet.add(g.user_id)

      if (g.benefit_type === 'PREMIUM_BETA_TESTER' || g.origin_reason === 'BETA_TESTER') {
        betaTesterUsersSet.add(g.user_id)
      }
      if (g.benefit_type === 'PREMIUM_FOUNDER' || g.origin_reason === 'FOUNDER') {
        founderUsersSet.add(g.user_id)
      }

      if (!hasNoExp && exp && exp >= nowIso && exp <= sevenDaysIso) {
        expiringIn7DaysCount++
      }
    }
  } catch (err) {
    console.warn('[commercialPlanService] Erro ao carregar grants para métricas:', err)
  }

  // Contabilizar novos cadastros e ativos em 30 dias
  let newSignupsLast7Days = 0
  let activeUsers30Days = 0

  for (const u of usersList) {
    const createdDate = new Date(u.created)
    if (createdDate >= sevenDaysAgo) newSignupsLast7Days++
    if (u.last_login_at && new Date(u.last_login_at) >= thirtyDaysAgo) {
      activeUsers30Days++
    }
  }

  const totalUsers = usersList.length
  const premiumUsers = allActivePremiumUsersSet.size
  const freeUsers = Math.max(0, totalUsers - premiumUsers)

  return {
    totalUsers,
    freeUsers,
    premiumUsers,
    courtesyPremiumUsers: courtesyPremiumUsersSet.size,
    betaTesterUsers: betaTesterUsersSet.size,
    founderUsers: founderUsersSet.size,
    activeGrantsCount,
    expiringIn7DaysCount,
    expiredGrantsCount,
    revokedGrantsCount,
    newSignupsLast7Days,
    activeUsers30Days,
    realRevenueBrl: 0, // Nunca simula receita fictícia
    isFinancialGatewayIntegrated: false, // APEX-COMMERCIAL-03 futuro
  }
}
