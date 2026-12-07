/**
 * src/services/emergencyFabricationGuard.ts
 *
 * APEX 2.01 — E4.3B.2c — GUARD TRANSACIONAL DA FABRICAÇÃO EMERGENCIAL (frontend).
 *
 * Camada PURA (sem I/O): deriva do estado PERSISTIDO (fila industrial carregada
 * de industrial_orders) se a disponibilidade emergencial do GP corrente já foi
 * consumida. É a prova no cliente dos requisitos da E4.3B.2c:
 *
 * - Limite de 1 fabricação emergencial por carreira/temporada/equipe/GP:
 *   derivado de DADOS PERSISTIDOS (nunca de memória de sessão), logo sobrevive
 *   ao recarregamento da página e é idêntico em abas diferentes.
 * - Timeout: NUNCA repete automaticamente — a nova tentativa só é permitida
 *   depois que o painel reconsultou o estado persistido (load da fila) e o
 *   guard confirmou que nenhuma ordem emergencial do GP existe.
 * - Simultaneidade entre abas: cada aba deriva o mesmo bloqueio da MESMA
 *   coleção persistida; a autoridade final segue sendo a transação do
 *   servidor (industrial_orders_emergency.js), que revalida tudo.
 *
 * NÃO duplica regra de negócio: este módulo não decide custos nem escreve
 * nada — apenas interpreta o estado persistido para HABILITAR ou BLOQUEAR o
 * botão de confirmação, com as mensagens canônicas pt-BR (terminologia APEX).
 *
 * ESPELHO DO SERVIDOR (conferido por leitura em 07/12/2026): o filtro do hook
 * `industrial_orders_emergency.js` é
 *   operation = 'EMERGENCY_FABRICATION' && request_gp_id = {:gp} && state != 'CANCELADA'
 * e o campo `operation` é gravado na ordem (linha 890). Este guard reproduz
 * exatamente esse predicado.
 *
 * Proibições respeitadas: sem `any`, sem supressão de TypeScript.
 */

/**
 * Forma mínima de uma ordem industrial usada pelo guard.
 * Aceita a view camelCase (IndustrialOrderView: requestGpId) e o registro
 * snake_case do banco (request_gp_id) — mesma tolerância de
 * emergencyFabricationAvailability.ts.
 */
export interface EmergencyGuardOrderLike {
  operation: string
  state: string
  requestGpId?: string
  request_gp_id?: string
}

/** True quando a ordem em fila consome o limite emergencial do GP informado. */
export function isEmergencyUsedInGpFromOrders(
  orders: readonly EmergencyGuardOrderLike[],
  gpId: string | null,
): boolean {
  if (!gpId) return false
  const target = gpId.trim().toUpperCase()
  return orders.some(
    (order) =>
      order.operation === 'EMERGENCY_FABRICATION' &&
      order.state !== 'CANCELADA' &&
      String(order.requestGpId ?? order.request_gp_id ?? '')
        .trim()
        .toUpperCase() === target,
  )
}

/* --------------------- mensagens canônicas (pt-BR) --------------------- */

/** Resultado DESCONHECIDO (timeout/rede): nunca repetir automaticamente. */
export const EMERGENCY_UNRESOLVED_RESULT_MESSAGE =
  'Não foi possível confirmar o resultado da operação (tempo limite ou falha de rede). ' +
  'A fila foi reconsultada pelo estado persistido: se a ordem emergencial aparecer para o ' +
  'GP corrente, a confirmação permanece bloqueada e nenhum segundo débito ocorrerá; caso não ' +
  'apareça, a disponibilidade foi preservada e uma nova tentativa pode ser avaliada.'

/** Fabricação concluída, mas a atualização VISUAL falhou — nunca sugerir repetir. */
export const EMERGENCY_SUCCESS_REFRESH_FAILED_MESSAGE =
  'A fabricação emergencial foi CONCLUÍDA pelo servidor (débito, recibo, estoque e limite ' +
  'aplicados na transação), porém a atualização da visualização falhou. Recarregue a página ' +
  'para ver saldo, estoque, ledger, teto orçamentário e histórico industrial. NÃO repita a ' +
  'operação — a chave de idempotência do servidor preserva os originais.'

/** Limite do GP já consumido segundo o estado persistido. */
export const EMERGENCY_LIMIT_CONSUMED_MESSAGE =
  'A disponibilidade emergencial deste GP já foi consumida pela equipe (1 por equipe por GP), ' +
  'segundo o estado persistido da fila industrial. A confirmação permanece bloqueada até o ' +
  'próximo GP.'
