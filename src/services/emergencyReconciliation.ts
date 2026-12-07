/**
 * src/services/emergencyReconciliation.ts
 *
 * APEX 2.01 — E4.3B.2c.3 — RESULTADO DESCONHECIDO E PRESERVAÇÃO DA CHAVE.
 *
 * PROBLEMA QUE ESTE MÓDULO RESOLVE
 * Quando a chamada da fabricação emergencial falha por timeout ou queda de
 * rede, o cliente NÃO SABE se a transação foi efetivada. A resposta anterior
 * era apenas recarregar a fila — o que deixa três riscos:
 *   1. afirmar "não aconteceu" quando a transação comitou (e liberar o botão);
 *   2. assumir "aconteceu" quando não aconteceu (e travar sem motivo);
 *   3. depender de uma chave NOVA na nova tentativa — se a chave mudasse, a
 *      idempotência do servidor não reconheceria a repetição e o segundo
 *      débito aconteceria.
 *
 * A CHAVE É DETERMINÍSTICA E RECONSTRUÍVEL NO CLIENTE
 * Conferido por leitura (07/12/2026), o servidor monta
 *   cycleSegment = 'IND-' + careerId[0..8] + '-' + seasonYear + '-' +
 *                  teamId[0..6].toUpperCase() + '-' + requestGpId.toUpperCase()
 *   idempotencyKey = cycleSegment + '#EMERGENCY_FABRICATION#' + componentType
 * e `buildIndustrialOrderKey`/`buildIndustrialCycleKey` produzem EXATAMENTE a
 * mesma string. Logo o cliente consegue consultar a ordem mesmo sem tê-la
 * recebido na resposta — a chave não depende de nada que se perca no timeout.
 *
 * NUNCA AFIRMAR AUSÊNCIA CEDO
 * Um "não encontrei" imediato não prova nada: a transação pode estar a caminho
 * do commit. A ausência só é declarada depois de TODAS as tentativas falharem
 * em encontrar, com intervalo crescente. Enquanto isso o veredito é
 * INDETERMINADO, e o painel mantém a confirmação bloqueada.
 *
 * ESCOPO: leitura apenas. Nada aqui grava, debita ou altera estado.
 */

import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import type { IndustrialOrderRecord } from '@/services/industrialPersistence'
import {
  getIndustrialOrderByIdempotencyKey,
  listIndustrialOrders,
} from '@/services/industrialPersistence'
import { buildIndustrialOrderKey } from '@/services/industrialStates'
import { isEmergencyUsedInGpFromOrders } from '@/services/emergencyFabricationGuard'

/* =============================== TIPOS =============================== */

export type EmergencyReconcileOutcome =
  /** A ordem existe: a transação comitou. Não repetir. */
  | 'CONCLUIDA'
  /** Provado que a ordem não existe, após todas as tentativas. */
  | 'AUSENTE'
  /** Não foi possível consultar: estado indeterminado, manter travado. */
  | 'INDETERMINADO'

export interface EmergencyReconcileResult {
  outcome: EmergencyReconcileOutcome
  /** Ordem encontrada (quando CONCLUIDA). */
  order: IndustrialOrderRecord | null
  /** Quantas tentativas foram feitas. */
  attempts: number
  /** Chave reconstruída — a MESMA que o servidor usaria. */
  idempotencyKey: string
  /** Motivo legível quando INDETERMINADO. */
  reason?: string
}

export interface EmergencyReconcileParams {
  careerId: string
  teamId: string
  seasonYear: number
  componentType: ChassisComponentCostKey
  requestGpId: string
}

/**
 * Dependências injetáveis — existem para TESTAR sem rede. O padrão usa as
 * funções canônicas de persistência; nada de reimplementação nas suítes.
 */
export interface EmergencyReconcileDeps {
  lookupByIdempotencyKey: (key: string) => Promise<IndustrialOrderRecord | null>
  listOrders: (params: {
    careerId: string
    teamId: string
    seasonYear: number
  }) => Promise<IndustrialOrderRecord[]>
  sleep: (ms: number) => Promise<void>
}

const defaultDeps: EmergencyReconcileDeps = {
  lookupByIdempotencyKey: getIndustrialOrderByIdempotencyKey,
  listOrders: (params) =>
    listIndustrialOrders({
      careerId: params.careerId,
      teamId: params.teamId,
      seasonYear: params.seasonYear,
    }),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

/** Intervalos entre tentativas (ms). Crescente: dá tempo do commit aparecer. */
export const RECONCILE_DELAYS_MS = [0, 600, 1500] as const

/* ============================== NÚCLEO ============================== */

/**
 * Reconstrói a chave canônica da ordem emergencial exatamente como o servidor.
 * Exposta porque o painel precisa MOSTRAR a chave preservada ao jogador.
 */
export function buildEmergencyIdempotencyKey(
  params: Pick<
    EmergencyReconcileParams,
    'careerId' | 'teamId' | 'seasonYear' | 'componentType' | 'requestGpId'
  >,
): string {
  return buildIndustrialOrderKey({
    careerId: params.careerId,
    teamId: params.teamId,
    seasonYear: params.seasonYear,
    operation: 'EMERGENCY_FABRICATION',
    componentType: params.componentType,
    requestGpId: params.requestGpId,
  })
}

/**
 * Reconcilia um resultado desconhecido contra o estado PERSISTIDO.
 *
 * Estratégia (nesta ordem, a cada tentativa):
 *   1. consulta direta pela chave reconstruída — o caminho canônico;
 *   2. se a consulta por chave falhar ou não achar, consulta a FILA do escopo e
 *      aplica o mesmo predicado do servidor (operation + GP + não cancelada).
 *      Isso cobre qualquer divergência de normalização na chave.
 *
 * Só devolve AUSENTE quando todas as tentativas foram concluídas SEM erro e
 * nenhuma encontrou a ordem. Qualquer falha de consulta em qualquer tentativa
 * torna o resultado INDETERMINADO — nunca "livre".
 */
export async function reconcileEmergencyFabrication(
  params: EmergencyReconcileParams,
  deps: Partial<EmergencyReconcileDeps> = {},
): Promise<EmergencyReconcileResult> {
  const resolved: EmergencyReconcileDeps = { ...defaultDeps, ...deps }
  const idempotencyKey = buildEmergencyIdempotencyKey(params)

  let attempts = 0
  let lastReason = ''

  for (const delay of RECONCILE_DELAYS_MS) {
    if (delay > 0) await resolved.sleep(delay)
    attempts++

    // 1. Caminho canônico: a chave reconstruída.
    try {
      const byKey = await resolved.lookupByIdempotencyKey(idempotencyKey)
      if (byKey) {
        return { outcome: 'CONCLUIDA', order: byKey, attempts, idempotencyKey }
      }
    } catch (err) {
      lastReason = describeError(err)
    }

    // 2. Caminho de tolerância: a fila do escopo com o predicado do servidor.
    try {
      const queue = await resolved.listOrders({
        careerId: params.careerId,
        teamId: params.teamId,
        seasonYear: params.seasonYear,
      })
      if (isEmergencyUsedInGpFromOrders(queue, params.requestGpId)) {
        const match =
          queue.find(
            (order) =>
              order.idempotency_key === idempotencyKey ||
              (String(order.operation) === 'EMERGENCY_FABRICATION' &&
                String(order.request_gp_id ?? '').toUpperCase() ===
                  params.requestGpId.toUpperCase() &&
                String(order.state) !== 'CANCELADA'),
          ) ?? null
        return { outcome: 'CONCLUIDA', order: match, attempts, idempotencyKey }
      }
    } catch (err) {
      lastReason = describeError(err)
    }
  }

  // Nenhuma tentativa encontrou a ordem. Isso só é prova de AUSÊNCIA se TODAS
  // as consultas rodaram sem erro; se houve qualquer falha, é INDETERMINADO.
  if (lastReason) {
    return {
      outcome: 'INDETERMINADO',
      order: null,
      attempts,
      idempotencyKey,
      reason: lastReason,
    }
  }

  return { outcome: 'AUSENTE', order: null, attempts, idempotencyKey }
}

function describeError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  return 'falha de consulta ao estado persistido'
}

/* ============================ MENSAGENS ============================ */

/** Ordem encontrada após resultado desconhecido — a transação comitou. */
export const RECONCILE_CONCLUDED_MESSAGE =
  'A fabricação emergencial FOI CONCLUÍDA pelo servidor. A ordem foi localizada pelo ' +
  'estado persistido com a MESMA chave de idempotência da tentativa — não houve segundo ' +
  'débito e não é preciso repetir a operação. Apenas recarregue a visualização.'

/** Provado que não houve ordem: a chave pode ser reaproveitada com segurança. */
export const RECONCILE_ABSENT_MESSAGE =
  'A operação não foi registrada no servidor. A chave de idempotência original foi ' +
  'preservada: uma nova tentativa com a MESMA chave é segura — se a transação ainda estiver ' +
  'em processamento, o servidor devolverá os registros originais em vez de debitar duas vezes.'

/** Não foi possível consultar: permanece travado. */
export const RECONCILE_INDETERMINATE_MESSAGE =
  'O estado da operação permanece INDETERMINADO: não foi possível consultar a fila ' +
  'industrial. A confirmação continua bloqueada até que o estado persistido seja lido. ' +
  'NÃO tente novamente às cegas — recarregue a página e verifique a fila.'
