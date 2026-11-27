// src/services/academyLedgerSyncModel.ts
// APEX GP MANAGER 2.0 — ACADEMY-LEDGER-SYNC-01
//
// Modelo puro da decisão de reconciliação entre `academy_contracts` (coleção
// canônica) e `contracts_ledger.academyDrivers` (snapshot JSON em career_state).
// É o espelho determinístico da lógica do hook
// pocketbase/hooks/academy_ledger_sync.js (endpoint /backend/v1/academy/reconcile),
// extraído para permitir homologação isolada (suíte ALS-01..14).
//
// Regras (idênticas ao hook):
// - A decisão usa APENAS o status do contrato canônico (ACTIVE = vínculo vigente).
// - A entrada do ledger NUNCA é apagada: apenas status/metadados mudam.
// - Contrato mais recente vence; ACTIVE vence sobre encerramento antigo do mesmo
//   piloto (recontratação legítima).
// - Chave idempotente derivada do CONTEÚDO processado (assinatura canônica).

export interface AcademyLedgerEntry {
  driverId?: string
  id?: string
  status?: string
  driverName?: string
  [key: string]: unknown
}

export interface AcademyLedgerChangedDriver {
  driverId: string
  from: string
  to: string
}

export interface AcademyLedgerSyncDecision {
  postAcademyDrivers: Array<AcademyLedgerEntry>
  changedDrivers: AcademyLedgerChangedDriver[]
  contentSignature: string
  receiptKey: string
}

/**
 * Resolve o status canônico vigente por driverId: o contrato mais recente vence;
 * ACTIVE sempre vence sobre encerramentos antigos (recontratação legítima).
 * `contracts` em ordem do mais recente para o mais antigo (como o hook lê -created).
 */
export function resolveCanonicalStatusByDriver(
  contracts: Array<{ driverId: string; status: string }>,
): Record<string, string> {
  const canonicalStatusByDriver: Record<string, string> = {}
  for (const ct of contracts) {
    if (!ct.driverId) continue
    const prev = canonicalStatusByDriver[ct.driverId]
    if (!prev) {
      canonicalStatusByDriver[ct.driverId] = ct.status
    } else if (ct.status === 'ACTIVE') {
      canonicalStatusByDriver[ct.driverId] = 'ACTIVE'
    }
  }
  return canonicalStatusByDriver
}

/**
 * Assinatura canônica do conjunto de mudanças (mesma construção do hook):
 * "driverId:from>to" ordenado e unido por "|"; vazia => NOOP.
 */
export function buildAcademyLedgerSyncSignature(
  changedDrivers: AcademyLedgerChangedDriver[],
): string {
  return changedDrivers
    .map((d) => `${d.driverId}:${d.from}>${d.to}`)
    .sort()
    .join('|')
}

/**
 * Chave idempotente do recibo (mesma construção do hook, sem o hash server-side:
 * a suíte compara apenas as assinaturas de conteúdo).
 */
export function buildAcademyLedgerReceiptKey(careerId: string, contentSignature: string): string {
  return (
    'ACADEMY_LEDGER_SYNC_01_' +
    careerId +
    '_' +
    (contentSignature ? contentSignature.slice(0, 32) : 'NOOP')
  )
}

/**
 * Motor puro de reconciliação: dado o snapshot atual do ledger e o mapa de status
 * canônicos vigentes, produz o ledger reconciliado + as mudanças + a assinatura.
 */
export function describeAcademyLedgerSyncDecision(
  preAcademyDrivers: Array<AcademyLedgerEntry>,
  canonicalStatusByDriver: Record<string, string>,
  nowIso: string,
): AcademyLedgerSyncDecision {
  let changedCount = 0
  const changedDrivers: AcademyLedgerChangedDriver[] = []

  const postAcademyDrivers = (preAcademyDrivers || []).map((item) => {
    if (!item || typeof item !== 'object') return item
    const dId = (item.driverId || item.id) as string | undefined
    if (!dId) return item

    const canonicalStatus = canonicalStatusByDriver[dId]

    // Sem contrato canônico registrado: vínculo legado, intocado.
    if (canonicalStatus === undefined) return item

    if (canonicalStatus === 'ACTIVE') {
      // Reconciliação também reativa: contrato ACTIVE sobre entrada
      // RELEASED/PROMOTED por dessincronismo restaura ACTIVE.
      if (item.status === 'ACTIVE' || item.status === undefined) return item
      changedCount++
      changedDrivers.push({ driverId: dId, from: String(item.status), to: 'ACTIVE' })
      return {
        ...item,
        status: 'ACTIVE',
        restoredAt: nowIso,
        syncSource: 'ACADEMY_LEDGER_SYNC_01',
      }
    }

    if (item.status === canonicalStatus) return item
    if (item.status !== 'ACTIVE' && item.status !== undefined) return item

    changedCount++
    changedDrivers.push({
      driverId: dId,
      from: String(item.status || 'ACTIVE'),
      to: canonicalStatus,
    })
    return {
      ...item,
      status: canonicalStatus,
      syncedAt: nowIso,
      syncSource: 'ACADEMY_LEDGER_SYNC_01',
      ...(canonicalStatus === 'RELEASED'
        ? { releasedAt: nowIso, releaseReason: 'ACADEMY_LEDGER_SYNC_01' }
        : {}),
    }
  })

  const contentSignature = buildAcademyLedgerSyncSignature(changedDrivers)
  return {
    postAcademyDrivers,
    changedDrivers,
    contentSignature,
    receiptKey: buildAcademyLedgerReceiptKey('career', contentSignature),
  }
}
