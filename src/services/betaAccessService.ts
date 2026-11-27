// src/services/betaAccessService.ts
// APEX GP Manager 2.0 — BETA-ACCESS-01: Controle de Acesso Beta com Feature Flag e Convites Administrativos
//
// Regras obrigatórias:
// 1. O SUPERADMIN tem acesso total irrestrito sempre.
// 2. Demais usuários existentes/novos ficam bloqueados até convite (estado default).
// 3. Usuário com convite PENDING: no primeiro login/acesso autorizado, marcar convite ACCEPTED (idempotente)
//    com accepted_by_user_id e, se target_grant for PREMIUM_BETA_TESTER / PREMIUM_COMPLETE,
//    gerar administrative_grants correspondente com idempotency_key reutilizando grantAdministrativeBenefit.
// 4. Usuário com convite ACCEPTED: acesso liberado, grant já concedido.
// 5. Convite REVOKED ou EXPIRED: bloqueio no próximo load (cache curto de 30-60s).
// 6. Auditoria em admin_audit_logs para cada ação administrativa (criar, revogar, reenviar, autorizar em lote).
// 7. Não enviar e-mails automáticos: código e link são gerados para cópia manual pelo admin.

import pb from '@/lib/pocketbase/client'
import {
  isUserAdmin,
  isUserSuperAdmin,
  type UserAuthProfile,
} from '@/services/authorizationService'
import { grantAdministrativeBenefit } from '@/services/commercialPlanService'
import { logAdminAction } from '@/services/adminAuditService'

export type BetaInviteStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED'
export type BetaTargetGrant = 'PREMIUM_BETA_TESTER' | 'PREMIUM_COMPLETE' | 'NONE'

export interface BetaInviteRecord {
  id: string
  email: string
  invite_code: string
  status: BetaInviteStatus
  target_grant: BetaTargetGrant
  invited_by?: string
  accepted_at?: string
  accepted_by_user_id?: string
  expires_at?: string
  notes?: string
  created: string
  updated: string
  expand?: {
    invited_by?: { id: string; name?: string; email?: string }
    accepted_by_user_id?: { id: string; name?: string; email?: string }
  }
}

export interface BetaAccessEvaluation {
  hasAccess: boolean
  reason:
    | 'SUPERADMIN'
    | 'ADMIN'
    | 'INVITE_ACCEPTED'
    | 'INVITE_CLAIMED'
    | 'NO_INVITE'
    | 'INVITE_REVOKED'
    | 'INVITE_EXPIRED'
    | 'UNAUTHENTICATED'
  invite?: BetaInviteRecord | null
}

export interface CreateBetaInviteInput {
  email: string
  inviteCode?: string
  targetGrant?: BetaTargetGrant
  expiresAtIso?: string
  notes?: string
  adminUserId?: string
  adminUserEmail?: string
}

// Cache curto de validação para evitar rajada de requests e viabilizar revogação rápida (< 30s)
interface CacheEntry {
  timestamp: number
  evaluation: BetaAccessEvaluation
}
const accessCache = new Map<string, CacheEntry>()
const CACHE_TTL_MS = 25 * 1000 // 25 segundos

/**
 * Limpa o cache local de acesso para um usuário ou todo o cache.
 */
export function invalidateBetaAccessCache(userId?: string): void {
  if (userId) {
    accessCache.delete(userId)
  } else {
    accessCache.clear()
  }
}

/**
 * Gera um código de convite amigável único no formato APEX-BETA-XXXXX.
 */
export function generateBetaInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let part = ''
  for (let i = 0; i < 6; i++) {
    part += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return `APEX-BETA-${part}`
}

/**
 * Normaliza e-mail.
 */
export function normalizeEmail(email?: string): string {
  if (!email) return ''
  return email.trim().toLowerCase()
}

/**
 * Busca convite ativo por e-mail ou código.
 */
export async function findBetaInviteByEmail(email: string): Promise<BetaInviteRecord | null> {
  const norm = normalizeEmail(email)
  if (!norm) return null
  try {
    const list = await pb.collection('beta_invites').getList<BetaInviteRecord>(1, 1, {
      filter: `email = "${norm}"`,
      sort: '-created',
    })
    return list.items[0] || null
  } catch {
    return null
  }
}

export async function findBetaInviteByCode(code: string): Promise<BetaInviteRecord | null> {
  const clean = code.trim().toUpperCase()
  if (!clean) return null
  try {
    const list = await pb.collection('beta_invites').getList<BetaInviteRecord>(1, 1, {
      filter: `invite_code = "${clean}"`,
      sort: '-created',
    })
    return list.items[0] || null
  } catch {
    return null
  }
}

/**
 * Avalia o acesso beta de um usuário de forma centralizada e idempotente.
 * Se o usuário tiver um convite PENDING válido, marca ACCEPTED e concede o benefício correspondente.
 */
export async function evaluateBetaAccess(
  user: UserAuthProfile | null | undefined,
  options: { bypassCache?: boolean } = {},
): Promise<BetaAccessEvaluation> {
  if (!user || !user.id || !user.email) {
    return { hasAccess: false, reason: 'UNAUTHENTICATED' }
  }

  // 1. SUPERADMIN e administradores têm acesso total irrestrito sempre
  if (isUserSuperAdmin(user) || isUserAdmin(user)) {
    return { hasAccess: true, reason: 'SUPERADMIN' }
  }

  const userId = user.id
  const userEmail = normalizeEmail(user.email)
  const now = Date.now()

  // Checar cache curto
  if (!options.bypassCache) {
    const cached = accessCache.get(userId)
    if (cached && now - cached.timestamp < CACHE_TTL_MS) {
      return cached.evaluation
    }
  }

  // 2. Buscar convite associado ao e-mail ou ao usuário
  let invite: BetaInviteRecord | null = null
  try {
    const filter = `email = "${userEmail}" || accepted_by_user_id = "${userId}"`
    const records = await pb.collection('beta_invites').getList<BetaInviteRecord>(1, 1, {
      filter,
      sort: '-created',
    })
    invite = records.items[0] || null
  } catch (err) {
    console.warn('[betaAccessService] Falha ao consultar beta_invites:', err)
  }

  let evaluation: BetaAccessEvaluation

  if (!invite) {
    evaluation = { hasAccess: false, reason: 'NO_INVITE', invite: null }
  } else if (invite.status === 'REVOKED') {
    evaluation = { hasAccess: false, reason: 'INVITE_REVOKED', invite }
  } else if (invite.status === 'EXPIRED') {
    evaluation = { hasAccess: false, reason: 'INVITE_EXPIRED', invite }
  } else if (invite.expires_at && new Date(invite.expires_at).getTime() < now) {
    // Expiração temporal detectada dinamicamente
    evaluation = { hasAccess: false, reason: 'INVITE_EXPIRED', invite }
  } else if (invite.status === 'ACCEPTED') {
    evaluation = { hasAccess: true, reason: 'INVITE_ACCEPTED', invite }
  } else if (invite.status === 'PENDING') {
    // 3. Primeiro login com convite pendente: resgate idempotente
    try {
      const claimedInvite = await claimPendingInviteForUser(invite, user)
      evaluation = { hasAccess: true, reason: 'INVITE_CLAIMED', invite: claimedInvite }
    } catch (claimErr) {
      console.error('[betaAccessService] Erro ao aceitar convite pendente:', claimErr)
      // Se falhar o claim por concorrência ou rede mas o convite for válido, concede provisoriamente
      evaluation = { hasAccess: true, reason: 'INVITE_ACCEPTED', invite }
    }
  } else {
    evaluation = { hasAccess: false, reason: 'NO_INVITE', invite }
  }

  // Atualizar cache
  accessCache.set(userId, { timestamp: now, evaluation })
  return evaluation
}

/**
 * Resgate seguro e idempotente de convite pendente para o usuário logado.
 */
async function claimPendingInviteForUser(
  invite: BetaInviteRecord,
  user: UserAuthProfile,
): Promise<BetaInviteRecord> {
  const userId = user.id!
  const nowIso = new Date().toISOString()

  // Atualizar convite para ACCEPTED
  const updatedInvite = await pb.collection('beta_invites').update<BetaInviteRecord>(invite.id, {
    status: 'ACCEPTED',
    accepted_at: nowIso,
    accepted_by_user_id: userId,
  })

  // Se houver benefício configurado (ex: PREMIUM_BETA_TESTER), conceder via commercialPlanService
  if (invite.target_grant && invite.target_grant !== 'NONE') {
    const idempotencyKey = `BETA_GRANT_${invite.id}_${userId}`
    const benefitType =
      invite.target_grant === 'PREMIUM_COMPLETE' ? 'PREMIUM_COMPLETE' : 'PREMIUM_BETA_TESTER'

    try {
      await grantAdministrativeBenefit({
        userId,
        benefitType,
        originReason: 'BETA_TESTER',
        originDescription: `Convite Beta ${invite.invite_code} aceito por ${user.email}`,
        durationDays: 'unlimited',
        adminNotes: `Concedido automaticamente na ativação do convite beta ${invite.invite_code}.`,
        adminUserId: invite.invited_by || userId,
        adminUserName: 'Sistema Beta APEX',
        idempotencyKey,
      })
    } catch (grantErr) {
      console.warn('[betaAccessService] Aviso ao conceder benefício do convite beta:', grantErr)
    }
  }

  // Registrar auditoria
  void logAdminAction({
    action: 'ACCEPT_BETA_INVITE',
    targetUserId: userId,
    targetUserEmail: user.email,
    beforeState: { status: invite.status, invite_code: invite.invite_code },
    afterState: { status: 'ACCEPTED', accepted_at: nowIso, accepted_by_user_id: userId },
    reason: `Convite beta aceito no login do usuário ${user.email}`,
  })

  return updatedInvite
}

/**
 * Cria um convite beta administrativo (Apenas SUPERADMIN ou admin).
 */
export async function createBetaInvite(input: CreateBetaInviteInput): Promise<BetaInviteRecord> {
  const email = normalizeEmail(input.email)
  if (!email || !email.includes('@')) {
    throw new Error('E-mail válido é obrigatório para gerar o convite.')
  }

  // Verificar se já existe convite para este e-mail
  const existing = await findBetaInviteByEmail(email)
  if (existing) {
    if (existing.status === 'ACCEPTED') {
      throw new Error(`O e-mail ${email} já possui convite aceito no sistema.`)
    }
    if (existing.status === 'PENDING') {
      throw new Error(
        `O e-mail ${email} já possui um convite pendente ativo (Código: ${existing.invite_code}). Utilize 'Reenviar'.`,
      )
    }
    // Se estava REVOKED ou EXPIRED, reativar o convite atualizando status para PENDING
    const inviteCode = input.inviteCode?.trim().toUpperCase() || existing.invite_code
    const updated = await pb.collection('beta_invites').update<BetaInviteRecord>(existing.id, {
      status: 'PENDING',
      invite_code: inviteCode,
      target_grant: input.targetGrant || 'PREMIUM_BETA_TESTER',
      expires_at: input.expiresAtIso || null,
      notes: input.notes || existing.notes || '',
      accepted_at: null,
      accepted_by_user_id: null,
    })

    invalidateBetaAccessCache()

    void logAdminAction({
      action: 'CREATE_BETA_INVITE',
      targetUserEmail: email,
      beforeState: { status: existing.status },
      afterState: { status: 'PENDING', invite_code: inviteCode },
      reason: `Reativação de convite beta para ${email}`,
    })

    return updated
  }

  const inviteCode = input.inviteCode?.trim().toUpperCase() || generateBetaInviteCode()
  const targetGrant = input.targetGrant || 'PREMIUM_BETA_TESTER'

  const record = await pb.collection('beta_invites').create<BetaInviteRecord>({
    email,
    invite_code: inviteCode,
    status: 'PENDING',
    target_grant: targetGrant,
    invited_by: input.adminUserId || pb.authStore.record?.id || null,
    expires_at: input.expiresAtIso || null,
    notes: input.notes || '',
  })

  invalidateBetaAccessCache()

  void logAdminAction({
    action: 'CREATE_BETA_INVITE',
    targetUserEmail: email,
    afterState: {
      email,
      invite_code: inviteCode,
      target_grant: targetGrant,
      expires_at: input.expiresAtIso || null,
    },
    reason: `Criação de convite beta para ${email}`,
  })

  return record
}

/**
 * Revoga um convite beta imediatamente.
 */
export async function revokeBetaInvite(
  inviteId: string,
  reason: string,
): Promise<BetaInviteRecord> {
  if (!reason || reason.trim().length < 3) {
    throw new Error('Justificativa para revogação do convite é obrigatória.')
  }

  const current = await pb.collection('beta_invites').getOne<BetaInviteRecord>(inviteId)
  const updated = await pb.collection('beta_invites').update<BetaInviteRecord>(inviteId, {
    status: 'REVOKED',
    notes: `${current.notes || ''}\n[Revogado em ${new Date().toISOString()}: ${reason}]`,
  })

  if (current.accepted_by_user_id) {
    invalidateBetaAccessCache(current.accepted_by_user_id)
  } else {
    invalidateBetaAccessCache()
  }

  void logAdminAction({
    action: 'REVOKE_BETA_INVITE',
    targetUserId: current.accepted_by_user_id,
    targetUserEmail: current.email,
    beforeState: { status: current.status },
    afterState: { status: 'REVOKED' },
    reason,
  })

  return updated
}

/**
 * Reenvia / regenera o código de um convite pendente para distribuição manual.
 */
export async function resendBetaInvite(inviteId: string): Promise<BetaInviteRecord> {
  const current = await pb.collection('beta_invites').getOne<BetaInviteRecord>(inviteId)
  if (current.status === 'ACCEPTED') {
    throw new Error('Convite já foi aceito e ativado pelo usuário.')
  }

  // Gera novo código ou renova status se expirado
  const newCode = generateBetaInviteCode()
  const updated = await pb.collection('beta_invites').update<BetaInviteRecord>(inviteId, {
    invite_code: newCode,
    status: 'PENDING',
  })

  invalidateBetaAccessCache()

  void logAdminAction({
    action: 'RESEND_BETA_INVITE',
    targetUserEmail: current.email,
    beforeState: { invite_code: current.invite_code },
    afterState: { invite_code: newCode, status: 'PENDING' },
    reason: `Regeneração de código de convite para ${current.email}`,
  })

  return updated
}

/**
 * Autoriza em lote uma lista de e-mails / usuários bloqueados.
 */
export async function batchAuthorizeBetaUsers(
  emails: string[],
  targetGrant: BetaTargetGrant = 'PREMIUM_BETA_TESTER',
  notes = 'Autorização em lote pelo Administrador',
): Promise<{ success: number; failed: number; results: BetaInviteRecord[] }> {
  let success = 0
  let failed = 0
  const results: BetaInviteRecord[] = []

  for (const email of emails) {
    const norm = normalizeEmail(email)
    if (!norm) continue
    try {
      const invite = await createBetaInvite({
        email: norm,
        targetGrant,
        notes,
      })
      results.push(invite)
      success++
    } catch (err) {
      console.warn(`[betaAccessService] Falha ao autorizar ${norm}:`, err)
      failed++
    }
  }

  void logAdminAction({
    action: 'BATCH_AUTHORIZE_BETA',
    reason: `Autorização em lote: ${success} autorizados, ${failed} falhas.`,
    afterState: { count: success, target_grant: targetGrant },
  })

  return { success, failed, results }
}

/**
 * Lista todos os convites beta para a aba do painel ADM.
 */
export async function listBetaInvites(): Promise<BetaInviteRecord[]> {
  try {
    return await pb.collection('beta_invites').getFullList<BetaInviteRecord>({
      sort: '-created',
      expand: 'invited_by,accepted_by_user_id',
    })
  } catch (err) {
    console.error('[betaAccessService] Erro ao listar convites:', err)
    return []
  }
}
