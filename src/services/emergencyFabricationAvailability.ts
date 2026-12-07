/**
 * src/services/emergencyFabricationAvailability.ts
 *
 * APEX 2.01 — E4.3B.2 — DISPONIBILIDADE EMERGENCIAL: EVIDÊNCIA, NÃO PRESUNÇÃO.
 *
 * Camada PURA (sem I/O, sem persistência, sem interface). Responde a UMA
 * pergunta para o diálogo de confirmação: "o que o cliente PODE AFIRMAR com
 * os dados que realmente tem em mãos sobre a fabricação emergencial deste GP?"
 *
 * Por que existe: a E4.3B.1 exibia as condições da modalidade como "a
 * verificar" fixo, e a E4.3B.2 (rodada anterior) alimentou
 * planEmergencyFabrication com um contexto CHUMBADO
 * (emergencyAlreadyUsedThisGp:false, operationalWindowOpen:true, ...). Nos dois
 * casos a tela falava sobre um estado que ninguém tinha consultado. Aqui a
 * regra é a inversa: cada condição só é marcada como atendida quando há
 * evidência REAL no estado carregado; sem evidência, é "a verificar".
 *
 * NÃO duplica regra de negócio: custos, elegibilidade definitiva e limite de
 * 1/equipe/GP continuam SÓ no servidor (industrial_orders_emergency.js), que
 * revalida tudo dentro da transação e é a autoridade final.
 *
 * Proibições respeitadas: sem `any`, sem supressão de TypeScript, sem
 * constantes financeiras locais.
 */

import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import { isEmergencyUsedInGpFromOrders } from '@/services/emergencyFabricationGuard'

/** Estado de UMA condição: provada, refutada, ou não verificável no cliente. */
export type EmergencyConditionState = 'ok' | 'blocked' | 'unknown'

/** Janela operacional do GP, derivada do calendário REAL da carreira. */
export interface EmergencyWindowFacts {
  /** Identificador canônico do GP corrente no formato do servidor (ex.: R7). */
  gpId: string | null
  /** True quando o evento corrente existe e ainda não foi encerrado. */
  eventOpen: boolean
  /**
   * True quando o fim de semana JÁ começou (classificação/treino/sprint/corrida).
   * A janela emergencial é ANTERIOR ao fim de semana.
   */
  weekendStarted: boolean
  /** True quando o resultado oficial já foi homologado (parque fechado). */
  resultHomologated: boolean
}

/**
 * Forma mínima aceita para uma ordem da fila: o registro persistido usa
 * `request_gp_id` (snake_case) e a view de interface usa `requestGpId`.
 * Aceitamos os dois para não acoplar a camada pura a um dos formatos.
 */
export interface EmergencyQueueOrderLike {
  operation: string
  state: string
  request_gp_id?: string
  requestGpId?: string
}

/** Entrada do diálogo de confirmação — tudo opcional: sem dado, sem afirmação. */
export interface EmergencyAvailabilityInput {
  /** Estoque físico REAL da família (null = inventário não consultado ainda). */
  hasEligibleReserve: boolean | null
  /** Fila industrial REAL do GP (null = fila não consultável com o gate atual). */
  queue: readonly EmergencyQueueOrderLike[] | null
  /** Janela operacional derivada do calendário (null = calendário não consultado). */
  window: EmergencyWindowFacts | null
  /** Especificação efetivamente selecionada (precedente do plano). */
  specificationSelected: boolean
  /** Consulta de especificações em andamento (sem leitura, sem afirmação). */
  specificationsLoading?: boolean
  /** Consulta de especificações indisponível (gate desativado/escopo ausente). */
  specificationsUnavailable?: boolean
  /** Implementação declarada do parque fechado (isParcFerme do TeamCarPage). */
  parcFerme: boolean
}

export interface EmergencyAvailabilityResolution {
  /**
   * Contexto REAL para planEmergencyFabrication. Quando uma condição não pôde
   * ser verificada, o campo fica como "não atendida" — que é o default
   * CONSERVADOR: nunca prometemos elegibilidade por ausência de dado.
   */
  context: {
    emergencyAlreadyUsedThisGp: boolean
    hasEligibleReserve: boolean
    specificationReleased: boolean
    operationalWindowOpen: boolean
    parcFermé: boolean
  }
  /**
   * Condições com o estado que o cliente REALMENTE pode afirmar. Cada uma é
   * exibida no diálogo com sua evidência; 'unknown' aparece como "a verificar".
   */
  conditions: Array<{ label: string; state: EmergencyConditionState }>
  /** True quando TODAS as condições são provadas — só então o custo é afirmável. */
  fullyEvidenced: boolean
  /** GP canônico para request_gp_id (null quando não derivável). */
  gpId: string | null
}

/** Rótulos canônicos das condições (pt-BR, terminologia APEX). */
export const EMERGENCY_CONDITION_LABELS = {
  specification: 'Especificação técnica previamente liberada',
  noReserve: 'Sem reserva elegível da família no estoque compartilhado',
  gpLimit: 'Limite emergencial disponível no GP (1 por equipe por GP)',
  window: 'Janela operacional anterior ao início do fim de semana',
  parcFerme: 'Equipe fora de parque fechado',
} as const

/**
 * E4-RF — PREDICADO ÚNICO.
 *
 * Este módulo tinha uma CÓPIA do predicado do guard. Com o guard ganhando escopo
 * explícito e tri-estado (E4-RF), manter duas implementações garantiria que uma
 * delas ficasse para trás — e as duas decidem sobre a mesma coisa: o limite do
 * GP. Agora delega ao guard.
 *
 * Diferença assumida: o guard devolve INDETERMINADO quando não consegue provar
 * nada, e aqui `indisponível` significa o mesmo (a condição aparece como "a
 * verificar", nunca como "atendida").
 */
function isEmergencyUsedInGp(
  queue: readonly EmergencyQueueOrderLike[],
  gpId: string | null,
): boolean {
  return isEmergencyUsedInGpFromOrders(queue, gpId)
}

/**
 * Resolve a disponibilidade emergencial a partir das evidências disponíveis.
 *
 * Regra: `unknown` NUNCA vira `ok`. O contexto entregue ao motor usa o valor
 * conservador quando o dado falta, e `fullyEvidenced` só é true quando todas
 * as condições foram efetivamente provadas.
 */
export function resolveEmergencyAvailability(
  input: EmergencyAvailabilityInput,
): EmergencyAvailabilityResolution {
  const {
    hasEligibleReserve,
    queue,
    window,
    specificationSelected,
    parcFerme,
    specificationsLoading,
    specificationsUnavailable,
  } = input

  const gpId = window?.gpId ?? null

  // ---- 1. Especificação liberada -------------------------------------------
  // Sem leitura confiável (consulta em curso ou indisponível) a condição é
  // "a verificar" — não "não atendida", porque não sabemos.
  const specState: EmergencyConditionState = specificationSelected
    ? 'ok'
    : specificationsUnavailable || specificationsLoading
      ? 'unknown'
      : 'blocked'

  // ---- 2. Ausência de reserva elegível no estoque físico --------------------
  // hasEligibleReserve=false é EVIDÊNCIA de ausência (leitura real do estoque);
  // true é evidência contrária; null é ausência de leitura.
  const noReserveState: EmergencyConditionState =
    hasEligibleReserve === null ? 'unknown' : hasEligibleReserve ? 'blocked' : 'ok'

  // ---- 3. Limite de 1 por equipe por GP ------------------------------------
  //
  // E4-RF: o predicado agora delega ao guard, que devolve `true` também quando
  // NÃO CONSEGUE provar disponibilidade (sem GP). Por isso a ausência de GP é
  // checada ANTES: continua sendo 'unknown' ("a verificar"), não 'blocked' —
  // o contrato do diálogo não mudou nesta rodada.
  const gpLimitState: EmergencyConditionState =
    queue === null || !gpId ? 'unknown' : isEmergencyUsedInGp(queue, gpId) ? 'blocked' : 'ok'

  // ---- 4. Janela operacional -----------------------------------------------
  let windowState: EmergencyConditionState = 'unknown'
  if (window && window.eventOpen && window.gpId) {
    if (!window.weekendStarted && !window.resultHomologated) {
      windowState = 'ok'
    } else {
      windowState = 'blocked'
    }
  } else if (window) {
    windowState = 'blocked'
  }

  // ---- 5. Parque fechado ----------------------------------------------------
  // isParcFerme é implementação declarada e sempre disponível na tela.
  const parcFermeState: EmergencyConditionState = parcFerme ? 'blocked' : 'ok'

  const conditions: Array<{ label: string; state: EmergencyConditionState }> = [
    { label: EMERGENCY_CONDITION_LABELS.specification, state: specState },
    { label: EMERGENCY_CONDITION_LABELS.noReserve, state: noReserveState },
    { label: EMERGENCY_CONDITION_LABELS.gpLimit, state: gpLimitState },
    { label: EMERGENCY_CONDITION_LABELS.window, state: windowState },
    { label: EMERGENCY_CONDITION_LABELS.parcFerme, state: parcFermeState },
  ]

  const fullyEvidenced = conditions.every((condition) => condition.state === 'ok')

  // Contexto do motor: campo sem evidência entra no valor CONSERVADOR.
  // operationalWindowOpen=false e specificationReleased=false são o padrão
  // seguro — o diálogo não afirma custo elegível nesse caso.
  const context = {
    emergencyAlreadyUsedThisGp: gpLimitUsedOrUnknown(gpLimitState),
    hasEligibleReserve: hasEligibleReserve === true,
    specificationReleased: specificationSelected,
    operationalWindowOpen: windowState === 'ok',
    parcFermé: parcFerme,
  }

  return { context, conditions, fullyEvidenced, gpId }
}

/**
 * Limite consumido: true quando PROVADO consumido; quando não verificável,
 * devolvemos true (conservador) para que o motor NÃO declare elegível.
 */
function gpLimitUsedOrUnknown(state: EmergencyConditionState): boolean {
  return state !== 'ok'
}

/**
 * Monta a lista de impedimentos que o cliente tem PROVA de que existem.
 * Usada para desabilitar a confirmação e explicar o motivo — nunca para
 * substituir a validação do servidor.
 */
export function listEvidencedBlockers(resolution: EmergencyAvailabilityResolution): string[] {
  return resolution.conditions
    .filter((condition) => condition.state === 'blocked')
    .map((condition) => condition.label)
}

/** Famílias aceitas pela modalidade emergencial (8 não-PU). */
export function isEmergencyEligibleFamily(
  componentType: string,
): componentType is ChassisComponentCostKey {
  return (
    componentType === 'floor' ||
    componentType === 'diffuser' ||
    componentType === 'brakes' ||
    componentType === 'front_wing' ||
    componentType === 'rear_wing' ||
    componentType === 'gearbox' ||
    componentType === 'sidepods' ||
    componentType === 'suspension'
  )
}
