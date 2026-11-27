/**
 * APEX-ROSTER-2028-01 — ETAPA 4B: execução segura da regularização 2028.
 *
 * FRONTEND: cliente do hook backend /backend/v1/roster-reg/run.
 * Toda a lógica de decisão (ordem efetiva, redistribuição, rescisão) é
 * SERVER-SIDE — o frontend só envia parâmetros e exibe o resultado.
 *
 * Confirmãção explícita: o painel em /roster-2028 só chama executeRoster2028Regularization()
 * depois de um duplo clique de confirmação (ver painel).
 *
 * MODO QA (isolation: true): o backend cria carreira/piloto/equipe sintéticos,
 * roda a regularização completa (idempotência REAL em career_receipts e
 * paddock_news) e devolve o resultado — a carreira real nunca é tocada.
 * O cleanup das fixtures QA é feito pelo painel (DELETE das fixtures listadas
 * na resposta do backend).
 */

import pb from '@/lib/pocketbase/client'

export const ROSTER_REG_TARGET_YEAR = 2028
/** Carreira real do usuário — nada de escrita nesta rodada (Etapa 4B). */
export const REAL_CAREER_ID = 'dz6x70tw5ce3vbr'

export interface RosterRegRunParams {
  /** Carreira alvo. Em isolation, é ignorada (fixtures sintéticas). */
  careerId?: string
  targetYear?: number
  /** Simulação: roda todo o cálculo e NÃO grava nada. */
  dryRun?: boolean
  /** Modo QA: fixtures sintéticas no PocketBase de teste (idempotência real). */
  isolation?: boolean
}

export interface RosterRegOperation {
  contractId: string
  driverId: string
  driverName: string
  fromRole: string
  toRole: string
  toTeamId: string
  kind: 'ROLE_CHANGE' | 'TEAM_MOVE'
}

export interface RosterRegPending {
  contractId: string
  driverId: string
  teamId: string
  reason: string
  terminated?: boolean
  error?: string
}

export interface RosterRegTermination {
  contractId: string
  driverId: string
  teamId: string
  driverName: string
  teamName: string
  costUsd: number
  newsSourceKey: string
}

export interface RosterRegRunResult {
  ok: boolean
  alreadyApplied: boolean
  receiptId: string | null
  receiptKey: string
  dryRun?: boolean
  isolated?: boolean
  totals: {
    teams: number
    redistributions: number
    unresolved: number
    terminations: number
    costsUsd: number
  } | null
  operations: RosterRegOperation[]
  terminationNews: RosterRegTermination[]
  newsCreated: string[]
  costs: { totalUsd: number; terminations: Array<{ contractId: string; costUsd: number }> } | null
  pending: RosterRegPending[]
  message: string
  /** Somente modo QA: fixtures criadas (para cleanup pelo painel). */
  qaFixtures?: { careerId: string; driverId: string; teamId: string; stamp: string }
}

export class RosterRegError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/**
 * Chama o hook backend. Usa fetch direto (mesmo padrão dos hooks existentes:
 * Authorization: token do pb.auth.store, corpo JSON).
 */
export async function runRoster2028Regularization(
  params: RosterRegRunParams,
): Promise<RosterRegRunResult> {
  const token = pb.authStore.token
  if (!token) {
    throw new RosterRegError(
      'Sessão necessária para executar a regularização (confirmação autenticada).',
      401,
    )
  }
  const base = pb.baseUrl.replace(/\/$/, '')
  const res = await fetch(base + '/backend/v1/roster-reg/run', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: token,
    },
    body: JSON.stringify({
      career_id: params.careerId,
      target_year: params.targetYear ?? ROSTER_REG_TARGET_YEAR,
      dry_run: Boolean(params.dryRun),
      isolation: Boolean(params.isolation),
    }),
  })

  let data: any = null
  try {
    data = await res.json()
  } catch {
    /* resposta vazia */
  }
  if (!res.ok) {
    throw new RosterRegError(
      String(data?.error ?? 'Falha na execução da regularização (' + res.status + ')'),
      res.status,
    )
  }
  return data as RosterRegRunResult
}

/**
 * Cleanup das fixtures do modo QA (painel): apaga carreira/piloto/equipe
 * sintéticos criados pelo hook. Usado APÓS validar o resultado.
 */
export async function cleanupQaFixtures(fix: {
  careerId: string
  driverId: string
  teamId: string
}): Promise<void> {
  for (const [collection, id] of [
    ['careers', fix.careerId],
    ['drivers', fix.driverId],
    ['teams', fix.teamId],
  ] as const) {
    try {
      await pb.collection(collection).delete(id)
    } catch {
      /* fixture já removida: idempotente */
    }
  }
}
