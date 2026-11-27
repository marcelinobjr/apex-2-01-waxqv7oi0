// src/services/adminAuditService.ts
// APEX GP Manager 2.0 — ADMIN-SUPERUSER-01: Registro e Consulta de Auditoria Administrativa
//
// Regras obrigatórias:
// Toda ação administrativa relevante é auditada com:
// - admin_id: ID do administrador atuante
// - admin_email: e-mail do administrador
// - action: identificador da ação
// - target_user_id: usuário alvo (se houver)
// - target_user_email: e-mail do alvo
// - career_id: ID da carreira (se houver)
// - before_state / after_state: estados antes e depois da mutação
// - reason: justificativa
// - created: timestamp automático

import pb from '@/lib/pocketbase/client'

export type AdminAuditAction =
  | 'VIEW_CAREER'
  | 'REPAIR_CAREER'
  | 'RESET_CAREER_LOCK'
  | 'CHANGE_PLAN'
  | 'CHANGE_ROLE'
  | 'SUSPEND_USER'
  | 'REACTIVATE_USER'
  | 'MANUAL_PREMIUM_GRANT'
  | 'REVOKE_GRANT'
  | 'UPDATE_ENTITLEMENT'
  | 'CREATE_BETA_INVITE'
  | 'REVOKE_BETA_INVITE'
  | 'RESEND_BETA_INVITE'
  | 'BATCH_AUTHORIZE_BETA'
  | 'ACCEPT_BETA_INVITE'

export interface AdminAuditRecord {
  id: string
  admin_id: string
  admin_email?: string
  action: AdminAuditAction | string
  target_user_id?: string
  target_user_email?: string
  career_id?: string
  before_state?: Record<string, unknown>
  after_state?: Record<string, unknown>
  reason?: string
  ip?: string
  created: string
  updated: string
  expand?: {
    admin_id?: { name?: string; email?: string }
    target_user_id?: { name?: string; email?: string }
  }
}

export interface RecordAdminAuditInput {
  action: AdminAuditAction | string
  targetUserId?: string
  targetUserEmail?: string
  careerId?: string
  beforeState?: Record<string, unknown>
  afterState?: Record<string, unknown>
  reason?: string
}

/**
 * Registra um evento de auditoria administrativa em admin_audit_logs.
 * Não bloqueante (erros são capturados e logados defensivamente).
 */
export async function logAdminAction(
  input: RecordAdminAuditInput,
): Promise<AdminAuditRecord | null> {
  const currentAdmin = pb.authStore.record
  if (!currentAdmin) return null

  try {
    const record = await pb.collection('admin_audit_logs').create<AdminAuditRecord>({
      admin_id: currentAdmin.id,
      admin_email: String(currentAdmin.email || ''),
      action: input.action,
      target_user_id: input.targetUserId || null,
      target_user_email: input.targetUserEmail || '',
      career_id: input.careerId || '',
      before_state: input.beforeState || {},
      after_state: input.afterState || {},
      reason: input.reason || '',
    })
    return record
  } catch (err) {
    console.warn('[adminAuditService] Falha ao registrar log de auditoria administrativa:', err)
    return null
  }
}

/**
 * Lista os registros de auditoria mais recentes (para a aba Auditoria do painel ADM).
 */
export async function listAdminAuditLogs(limit = 100): Promise<AdminAuditRecord[]> {
  try {
    return await pb.collection('admin_audit_logs').getFullList<AdminAuditRecord>({
      sort: '-created',
      batch: limit,
      expand: 'admin_id,target_user_id',
    })
  } catch (err) {
    console.warn('[adminAuditService] Falha ao listar logs de auditoria:', err)
    return []
  }
}
