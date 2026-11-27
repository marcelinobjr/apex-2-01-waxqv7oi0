// src/services/academyLedgerReconciliationService.ts
// APEX GP MANAGER 2.0 — ACADEMY-LEDGER-SYNC-01
//
// Reconciliação lazy entre `academy_contracts` (coleção canônica) e
// `contracts_ledger.academyDrivers` (snapshot JSON em career_state).
//
// Executa no carregamento da página Minha Academia (DriverAcademyPage) e corrige
// dessincronismos onde o contrato canônico não está mais ACTIVE (RELEASED,
// PROMOTED, EXPIRED...) mas a entrada no ledger ainda está ACTIVE — fazendo o
// piloto continuar listado incorretamente.
//
// A mutação real acontece no servidor (hook /backend/v1/academy/reconcile,
// gravação pontual via json_set — respeita o limite de 1 MB do ledger) e é
// idempotente por recibo em career_receipts: reexecutar não muda nada.
// Se o endpoint não estiver disponível (ex.: offline), o app segue com o
// estado atual sem bloquear a página.

import pb from '@/lib/pocketbase/client'
import type { CareerRecord, CareerStateRecord } from '@/services/career'

export interface AcademyLedgerReconciliationResult {
  ran: boolean
  changedCount: number
  changedDriverIds: string[]
  updatedCareerState: CareerStateRecord | null
  alreadyApplied: boolean
  idempotencyKey: string | null
  message: string
}

/** Chave de sessão por carreira: evita chamar o endpoint repetidamente na mesma navegação. */
const reconciledThisSession = new Set<string>()

export function resetAcademyReconciliationSession(): void {
  reconciledThisSession.clear()
}

export async function reconcileAcademyLedger(
  career: CareerRecord,
  careerState: CareerStateRecord | null,
  options?: { force?: boolean },
): Promise<AcademyLedgerReconciliationResult> {
  const failure: AcademyLedgerReconciliationResult = {
    ran: false,
    changedCount: 0,
    changedDriverIds: [],
    updatedCareerState: null,
    alreadyApplied: false,
    idempotencyKey: null,
    message: '',
  }

  if (!career?.id) {
    return { ...failure, message: 'Sem carreira ativa — reconciliação não executada.' }
  }
  if (typeof window === 'undefined' || !pb.authStore.isValid) {
    return { ...failure, message: 'Sessão inválida — reconciliação não executada.' }
  }
  if (!options?.force && reconciledThisSession.has(career.id)) {
    return { ...failure, message: 'Já reconciliado nesta sessão.' }
  }

  reconciledThisSession.add(career.id)

  try {
    const token = pb.authStore.token
    const baseUrl = pb.baseUrl.replace(/\/$/, '')
    const res = await fetch(`${baseUrl}/backend/v1/academy/reconcile`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: token } : {}),
      },
      body: JSON.stringify({ career_id: career.id }),
    })
    const data = (await res.json().catch(() => ({}))) as {
      success?: boolean
      already_applied?: boolean
      changed_count?: number
      changed_drivers?: Array<{ driverId: string; from: string; to: string }>
      idempotency_key?: string
      message?: string
    }

    if (!res.ok || !data.success) {
      const message = data.message || `Erro ${res.status} na reconciliação da Academy.`
      console.warn('[academyLedgerReconciliation] Falha no endpoint:', message)
      return { ...failure, message }
    }

    const changedDrivers = Array.isArray(data.changed_drivers) ? data.changed_drivers : []

    // Endpoint aplicou mudanças: recarregar o career_state refletido no ledger.
    let updatedState: CareerStateRecord | null = null
    if ((data.changed_count || 0) > 0 && careerState) {
      try {
        const { careerService } = await import('@/services/career')
        updatedState = await careerService.getCareerState(career.id)
      } catch (reloadErr) {
        console.warn('[academyLedgerReconciliation] Falha ao recarregar career_state:', reloadErr)
      }
    }

    return {
      ran: true,
      changedCount: data.changed_count || 0,
      changedDriverIds: changedDrivers.map((d) => d.driverId),
      updatedCareerState: updatedState,
      alreadyApplied: !!data.already_applied,
      idempotencyKey: data.idempotency_key || null,
      message: data.message || 'Reconciliação concluída.',
    }
  } catch (err) {
    console.warn('[academyLedgerReconciliation] Erro inesperado:', err)
    return { ...failure, message: 'Erro de rede na reconciliação da Academy.' }
  }
}
