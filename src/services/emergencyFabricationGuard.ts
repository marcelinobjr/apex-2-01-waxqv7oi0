/**
 * src/services/emergencyFabricationGuard.ts
 *
 * APEX 2.01 — E4.3B.2c / E4-RF — GUARD TRANSACIONAL DA FABRICAÇÃO EMERGENCIAL.
 *
 * Camada PURA (sem I/O): interpreta o estado PERSISTIDO (ordens de
 * industrial_orders) para dizer se a disponibilidade emergencial de um escopo
 * já foi consumida. É a prova no cliente do requisito da E4.3B.2c:
 *
 *   "Limite de UMA fabricação emergencial por equipe e GP,
 *    independentemente da família."
 *
 * ---------------------------------------------------------------------------
 * E4-RF (07/12/2026) — ESCOPO EXPLÍCITO, SEM DEPENDER DE FILA PRÉ-FILTRADA
 * ---------------------------------------------------------------------------
 * Antes, o guard recebia uma fila e comparava só operação + GP + estado. Todo o
 * resto do escopo (carreira, equipe, temporada) ficava IMPLÍCITO: funcionava
 * porque `listIndustrialOrders({ teamId })` já entregava a fila recortada por
 * equipe. Isso é uma dependência não declarada — se qualquer caminho futuro
 * carregasse a fila sem o recorte, uma ordem de OUTRA equipe bloquearia esta.
 *
 * Agora o escopo é parte do CONTRATO. Nada é inferido da consulta: carreira,
 * equipe, temporada, GP, operação e estado são lidos da própria ordem.
 *
 * ---------------------------------------------------------------------------
 * TRI-ESTADO: "não sei" NUNCA vira "pode"
 * ---------------------------------------------------------------------------
 * O retorno é 'LIVRE' | 'CONSUMIDO' | 'INDETERMINADO'. É a correção do risco
 * anterior: a versão antiga devolvia `false` quando faltava o GP, e `false`
 * significava "disponível" — ausência de dado liberava a operação. A tranca
 * existia, mas em OUTRO lugar (o `canConfirm` do painel exigia gpId). Agora a
 * proteção está no guard:
 *
 *   - GP ausente                  ⇒ INDETERMINADO
 *   - ordem com escopo incompleto ⇒ INDETERMINADO (não pode ser descartada
 *                                    nem confirmada: se fosse emergencial do
 *                                    escopo, liberar seria um segundo débito)
 *   - consulta indisponível       ⇒ INDETERMINADO (ver `indeterminateResolution`)
 *   - só então LIVRE / CONSUMIDO
 *
 * ---------------------------------------------------------------------------
 * ESPELHO DO SERVIDOR
 * ---------------------------------------------------------------------------
 * Conferido por leitura (07/12/2026): o hook `industrial_orders_emergency.js`
 * filtra `operation = 'EMERGENCY_FABRICATION' && request_gp_id = {:gp} &&
 * state != 'CANCELADA'`, sempre dentro do escopo carreira/equipe/temporada que
 * a transação carrega da carreira. Este guard reproduz o MESMO predicado, com
 * o escopo agora explícito.
 *
 * AUTORIDADE: o guard só HABILITA ou BLOQUEIA um botão. A autoridade final
 * continua sendo a transação do servidor (índice único de idempotência +
 * revalidação no hook). Nada aqui escreve, debita ou altera estado.
 *
 * Proibições respeitadas: sem `any`, sem supressão de TypeScript, sem cast
 * inseguro, sem campo inventado.
 */

/* ============================== CONTRATO ============================== */

/**
 * Forma mínima de uma ordem lida pelo guard.
 *
 * Aceita o registro snake_case do banco (`IndustrialOrderRecord`) e a view
 * camelCase do painel (`IndustrialOrderView`), como já fazia a versão anterior.
 * Os campos de ESCOPO nascem opcionais porque a view do painel não os carrega
 * hoje — e é justamente por isso que a ausência deles precisa ser tratada como
 * INDETERMINADO, não como "livre".
 */
export interface EmergencyGuardOrderLike {
  /** Identificador da ordem (só para diagnóstico: NUNCA decide). */
  id?: string
  operation: string
  state: string
  requestGpId?: string
  request_gp_id?: string
  /** Escopo persistido. Ausente na view do painel antes de a E4-RF carregá-lo. */
  career_id?: string
  team_id?: string
  season_year?: number
}

/** Escopo contra o qual o limite emergencial é avaliado. */
export interface EmergencyGuardScope {
  careerId: string
  teamId: string
  seasonYear: number
  gpId: string
}

/**
 * Veredito do guard.
 *
 * `INDETERMINADO` não é erro nem "livre": significa que não há evidência
 * suficiente para afirmar qualquer coisa. Quem consome DEVE manter a operação
 * bloqueada — nunca tratar como disponibilidade.
 */
export type EmergencyGpLimitVerdict = 'LIVRE' | 'CONSUMIDO' | 'INDETERMINADO'

export interface EmergencyGpLimitResolution {
  verdict: EmergencyGpLimitVerdict
  /** Ordem que consome o limite, quando o veredito é CONSUMIDO. */
  consumingOrderId: string | null
  /** Motivo legível quando o veredito é INDETERMINADO. */
  reason?: string
}

/** Operação industrial que consome o limite emergencial do GP. */
export const EMERGENCY_OPERATION = 'EMERGENCY_FABRICATION' as const

/** Estado que RETIRA a ordem do limite (cancelada não consome). */
export const EMERGENCY_CANCELLED_STATE = 'CANCELADA' as const

/* =============================== NÚCLEO =============================== */

function normalize(value: unknown): string {
  return typeof value === 'string' ? value.trim().toUpperCase() : ''
}

/** GP canônico da ordem, tolerando snake_case e camelCase. */
function orderGpId(order: EmergencyGuardOrderLike): string {
  return normalize(order.requestGpId ?? order.request_gp_id)
}

/** Temporada canônica da ordem (null quando ausente ou não numérica). */
function orderSeasonYear(order: EmergencyGuardOrderLike): number | null {
  const value = order.season_year
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * True quando a ordem PERTENCE ao escopo. Campos ausentes na ordem retornam
 * `null` — "não sei", que se propaga como INDETERMINADO. Nunca `false`, que
 * significaria "é de outro escopo, pode ignorar".
 */
function orderMatchesScope(
  order: EmergencyGuardOrderLike,
  scope: EmergencyGuardScope,
): boolean | null {
  const career = normalize(order.career_id)
  const team = normalize(order.team_id)
  const season = orderSeasonYear(order)

  // Campo ausente: não é possível posicionar a ordem dentro ou fora do escopo.
  if (!career || !team || season === null) return null

  return (
    career === normalize(scope.careerId) &&
    team === normalize(scope.teamId) &&
    season === scope.seasonYear
  )
}

/**
 * Avalia o limite emergencial do escopo contra as ordens fornecidas.
 *
 * Regra: uma fabricação emergencial por EQUIPE e GP, independentemente da
 * família — a família NÃO entra no predicado.
 *
 * Ordem de avaliação:
 *  1. escopo incompleto (GP vazio) ⇒ INDETERMINADO;
 *  2. ordem emergencial do escopo, não cancelada ⇒ CONSUMIDO;
 *  3. ordem cujo escopo não pôde ser determinado ⇒ INDETERMINADO
 *     (conservador: pode ser do escopo, e liberar seria um segundo débito);
 *  4. nenhuma ⇒ LIVRE.
 */
export function resolveEmergencyGpLimit(params: {
  orders: readonly EmergencyGuardOrderLike[]
  scope: EmergencyGuardScope
}): EmergencyGpLimitResolution {
  const { orders, scope } = params

  if (!normalize(scope.gpId)) {
    return {
      verdict: 'INDETERMINADO',
      consumingOrderId: null,
      reason: 'GP operacional ausente: o limite emergencial não pode ser avaliado.',
    }
  }

  let escopoIndeterminado = false

  for (const order of orders) {
    // Só ordens emergenciais disputam o limite.
    if (normalize(order.operation) !== EMERGENCY_OPERATION) continue
    // Ordem cancelada não consome o limite.
    if (normalize(order.state) === EMERGENCY_CANCELLED_STATE) continue

    // O GP é checado antes do escopo: uma ordem de OUTRO GP nunca consome este.
    if (orderGpId(order) && orderGpId(order) !== normalize(scope.gpId)) continue

    const pertence = orderMatchesScope(order, scope)

    if (pertence === null) {
      // Pode ser do escopo e estar consumindo. Não há como afirmar.
      escopoIndeterminado = true
      continue
    }

    if (pertence) {
      return { verdict: 'CONSUMIDO', consumingOrderId: orderIdOf(order) }
    }
  }

  if (escopoIndeterminado) {
    return {
      verdict: 'INDETERMINADO',
      consumingOrderId: null,
      reason:
        'Há ordem emergencial no GP sem escopo verificável (carreira/equipe/temporada ' +
        'ausentes). Liberar poderia permitir um segundo débito no mesmo escopo.',
    }
  }

  return { verdict: 'LIVRE', consumingOrderId: null }
}

/**
 * Identificador da ordem, quando disponível. Usado apenas para diagnóstico —
 * nunca para decidir.
 */
function orderIdOf(order: EmergencyGuardOrderLike): string | null {
  return typeof order.id === 'string' && order.id ? order.id : null
}

/**
 * Resolução de indisponibilidade da consulta.
 *
 * Quando a fila industrial NÃO pôde ser lida, o veredito é INDETERMINADO —
 * independentemente do escopo. Existir "nenhuma ordem em mãos" não prova nada:
 * é exatamente o estado em que um segundo débito aconteceria.
 */
export function indeterminateResolution(reason: string): EmergencyGpLimitResolution {
  return { verdict: 'INDETERMINADO', consumingOrderId: null, reason }
}

/**
 * Compatibilidade: veredito booleano derivado.
 *
 * ATENÇÃO ao consumir: `true` aqui significa "consumo PROVADO". O complemento
 * (`false`) NÃO significa "livre": inclui INDETERMINADO. Quem decide liberar
 * precisa checar o veredito tri-estado (ou `=== 'LIVRE'`), nunca este booleano
 * sozinho.
 */
export function isProvenConsumed(resolution: EmergencyGpLimitResolution): boolean {
  return resolution.verdict === 'CONSUMIDO'
}

/**
 * Adaptador de compatibilidade para os consumidores antigos que passavam uma
 * fila e um gpId. Mantido porque as suítes EMG o utilizam e elas são
 * PRESERVADAS nesta rodada.
 *
 * Diferença de comportamento em relação à versão anterior: GP ausente agora
 * devolve `true` (não é possível provar disponibilidade ⇒ não libera). Antes
 * devolvia `false`, que liberava.
 *
 * NÃO usar em código novo: prefira `resolveEmergencyGpLimit`, que devolve o
 * veredito tri-estado e o motivo.
 */
export function isEmergencyUsedInGpFromOrders(
  orders: readonly EmergencyGuardOrderLike[],
  gpId: string | null,
): boolean {
  if (!normalize(gpId)) {
    // Sem GP não há como afirmar que está livre: conservador.
    return true
  }

  const target = normalize(gpId)
  for (const order of orders) {
    if (normalize(order.operation) !== EMERGENCY_OPERATION) continue
    if (normalize(order.state) === EMERGENCY_CANCELLED_STATE) continue
    if (orderGpId(order) === target) return true
  }
  return false
}

/* --------------------- mensagens canônicas (pt-BR) --------------------- */

/**
 * Resultado DESCONHECIDO (timeout/rede): nunca repetir automaticamente.
 * PRESERVADA da versão anterior — o painel e as suítes dependem dela.
 */
export const EMERGENCY_UNRESOLVED_RESULT_MESSAGE =
  'Não foi possível confirmar o resultado da operação (tempo limite ou falha de rede). ' +
  'A fila foi reconsultada pelo estado persistido: se a ordem emergencial aparecer para o ' +
  'GP corrente, a confirmação permanece bloqueada e nenhum segundo débito ocorrerá; caso não ' +
  'apareça, a disponibilidade foi preservada e uma nova tentativa pode ser avaliada.'

/**
 * Fabricação concluída, mas a atualização VISUAL falhou — nunca sugerir repetir.
 * PRESERVADA: é a mensagem cobrada pelo cenário EMG-13.
 */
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
