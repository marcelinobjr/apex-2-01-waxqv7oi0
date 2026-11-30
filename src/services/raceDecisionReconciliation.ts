/**
 * APEX GP Manager 2.0 — BUG-WEATHER-DNF-LOCK: Reconciliação canônica de decisões
 * pendentes do jogador (itens 3 e 4 do plano de correção).
 *
 * PROBLEMA: decisões do jogador ficavam vinculadas a um piloto que abandonou
 * (DNF). Uma decisão pendente de piloto DNF nunca é resolvida — a UI bloqueia
 * Play/velocidades/FIM/Oficializar e o jogador fica preso no box ("Carro
 * abandonou a prova" nos 3 botões de decisão). O mesmo vale para decisões
 * órfãs que sobrevivem ao fim da prova ou a carregar/retomar uma corrida
 * salva.
 *
 * CONTRATO ÚNICO — chamado nos 4 pontos de entrada:
 * - Na CRIAÇÃO de decisões (fim de cada volta simulada);
 * - Na MUDANÇA de status de piloto (transição para DNF);
 * - No CARREGAMENTO/RETOMADA de corrida salva;
 * - ANTES de determinar bloqueio de controles.
 *
 * REGRAS:
 * - Só decisão PENDENTE (resolved=false) de piloto ATIVO (status 'FINISHED',
 *   i.e. ainda na prova) é válida e bloqueia a simulação.
 * - Decisão de piloto DNF/DNS → encerrada automaticamente com motivo
 *   registrado (AUTO_CLOSED_DNF / AUTO_CLOSED_ORPHAN), sem executar ação
 *   operacional.
 * - Decisão pendente com a prova já encerrada → encerrada com
 *   AUTO_CLOSED_RACE_END (nada mais é acionável).
 * - Pit stop programado (pendingPitStop) e parada em serviço de piloto que
 *   abandonou são cancelados.
 * - Histórico de decisões/eventos/rádio é PRESERVADO (só acrescenta).
 * - Idempotente: rodar duas vezes produz o mesmo resultado.
 */

import type {
  InteractiveDriverRuntimeState,
  InteractiveRaceSessionState,
  LiveRadioMessage,
  PendingPlayerDecision,
} from './raceInteractiveModel'

export interface DecisionReconciliationResult {
  /** Decisões pendentes após a reconciliação (encerradas entram com resolved=true). */
  pendingDecisions: PendingPlayerDecision[]
  /** Estado dos pilotos após cancelamento de pit stop programado de abandonos. */
  drivers: InteractiveDriverRuntimeState[]
  /** Ids das decisões encerradas automaticamente nesta passada. */
  closedDecisionIds: string[]
  /** Ids dos pilotos (DNF) cujo pit stop programado foi cancelado. */
  cancelledPitStopDriverIds: string[]
  /** Mensagens de rádio informativas geradas (auditoria). */
  radioMessages: LiveRadioMessage[]
}

const DNF_STATUSES = ['DNF_MECHANICAL', 'DNF_COLLISION', 'DNS'] as const

function isDriverInactive(d: InteractiveDriverRuntimeState | undefined): boolean {
  if (!d) return true // piloto não existe mais no estado → decisão órfã
  return (DNF_STATUSES as readonly string[]).includes(d.status)
}

export function reconcileOrphanDecisions(
  state: InteractiveRaceSessionState,
): DecisionReconciliationResult {
  const closedDecisionIds: string[] = []
  const cancelledPitStopDriverIds: string[] = []
  const radioMessages: LiveRadioMessage[] = []

  const driverById = new Map(state.drivers.map((d) => [d.driverId, d]))

  // 1. Encerrar decisões pendentes de piloto inativo (DNF/DNS/órfã).
  const pendingDecisions = state.pendingDecisions.map((pd) => {
    if (pd.resolved) return pd
    const driver = driverById.get(pd.driverId)
    // INCIDENT-ALERT-LOCK-01 (30/11/2026): decisão sem NENHUMA opção acionável é
    // puramente informativa (ex.: INCIDENT_ALERT "BYR rodou no Setor 2"). Ela não
    // tem como ser resolvida pela interface, então ou bloqueia a prova para
    // sempre ou se acumula uma por incidente. Aqui ela é ENCERRADA como
    // informativa (o rádio já registra o incidente), sem ação operacional.
    const semOpcaoAcionavel = (pd.options || []).length === 0
    if (semOpcaoAcionavel && !pd.resolved) {
      closedDecisionIds.push(pd.id)
      radioMessages.push({
        id: `rad_reconcile_info_${pd.id}`,
        lap: state.currentSimulatedLap,
        channel: driver?.carIndex === 2 ? 'driver2' : 'driver1',
        driverId: pd.driverId,
        speaker: 'SYSTEM',
        text: `${pd.driverShort}: ${pd.title} — aviso registrado, sem ação necessária nos boxes.`,
        severity: 'info',
        timestamp: new Date().toISOString(),
      })
      return {
        ...pd,
        resolved: true,
        resolvedAt: new Date().toISOString(),
        chosenOptionId: 'AUTO_CLOSED_INFORMATIONAL',
      }
    }
    if (!isDriverInactive(driver)) return pd
    closedDecisionIds.push(pd.id)
    radioMessages.push({
      id: `rad_reconcile_${pd.id}`,
      lap: state.currentSimulatedLap,
      channel: driver?.carIndex === 2 ? 'driver2' : 'driver1',
      driverId: pd.driverId,
      speaker: 'ENGINEER',
      text: driver
        ? `${pd.driverShort} abandonou a prova — decisão estratégica "${pd.title}" encerrada sem ação operacional nos boxes.`
        : `Decisão de ${pd.driverShort} encerrada automaticamente (registro não encontrado no estado da sessão).`,
      severity: 'warn',
      timestamp: new Date().toISOString(),
    })
    return {
      ...pd,
      resolved: true,
      resolvedAt: new Date().toISOString(),
      chosenOptionId: driver ? 'AUTO_CLOSED_DNF' : 'AUTO_CLOSED_ORPHAN',
    }
  })

  // 2. Encerrar decisões pendentes remanescentes quando a prova já acabou —
  //    nada mais é acionável e deixar pendente trava FIM/Oficializar.
  // BUG-WEATHER-DNF-LOCK: encerramento IMUTÁVEL (a versão anterior mutava os objetos
  // do array de entrada, violando o contrato imutável do motor).
  let pendingDecisionsFinal = pendingDecisions
  if (state.isFinished) {
    pendingDecisionsFinal = pendingDecisions.map((pd) => {
      if (pd.resolved) return pd
      closedDecisionIds.push(pd.id)
      radioMessages.push({
        id: `rad_reconcile_end_${pd.id}`,
        lap: state.currentSimulatedLap,
        channel: 'team',
        speaker: 'SYSTEM',
        text: `Prova encerrada — decisão "${pd.title}" encerrada automaticamente.`,
        severity: 'info',
        timestamp: new Date().toISOString(),
      })
      return {
        ...pd,
        resolved: true,
        resolvedAt: new Date().toISOString(),
        chosenOptionId: 'AUTO_CLOSED_RACE_END',
      }
    })
  }

  // 3. Cancelar pit stop programado/em serviço (não executado) de piloto que abandonou.
  const drivers = state.drivers.map((d) => {
    if ((d.pendingPitStop || d.isServingPitStop) && d.status !== 'FINISHED') {
      cancelledPitStopDriverIds.push(d.driverId)
      radioMessages.push({
        id: `rad_reconcile_pit_${d.driverId}`,
        lap: state.currentSimulatedLap,
        channel: d.carIndex === 2 ? 'driver2' : 'driver1',
        driverId: d.driverId,
        speaker: 'ENGINEER',
        text: `Parada programada de ${d.driverShort} cancelada — carro abandonou a prova.`,
        severity: 'warn',
        timestamp: new Date().toISOString(),
      })
      return { ...d, pendingPitStop: undefined, isServingPitStop: false }
    }
    return d
  })

  return {
    pendingDecisions: pendingDecisionsFinal,
    drivers,
    closedDecisionIds,
    cancelledPitStopDriverIds,
    radioMessages,
  }
}

/**
 * Aplica o resultado da reconciliação ao estado da sessão (imutável em
 * drivers/decisões; rádio é histórico — só acrescenta). Idempotente.
 */
export function applyDecisionReconciliation(
  state: InteractiveRaceSessionState,
): InteractiveRaceSessionState {
  const result = reconcileOrphanDecisions(state)
  const nothingToDo =
    result.closedDecisionIds.length === 0 && result.cancelledPitStopDriverIds.length === 0
  if (nothingToDo) return state
  return {
    ...state,
    pendingDecisions: result.pendingDecisions,
    drivers: result.drivers,
    radioMessages: [...state.radioMessages, ...result.radioMessages],
  }
}

/**
 * Reconcilia SEM alterar o estado (variante "seca", para o caminho interno do
 * motor que já recompõe o objeto de estado e precisa apenas dos dados): aplica
 * o cancelamento de pit aos drivers e devolve também o rádio a anexar.
 * Idempotente: se nada muda, radioMessages vem vazio.
 */
export function computeDecisionReconciliation(state: InteractiveRaceSessionState): {
  drivers: InteractiveDriverRuntimeState[]
  pendingDecisions: PendingPlayerDecision[]
  radioMessages: LiveRadioMessage[]
  changed: boolean
} {
  const result = reconcileOrphanDecisions(state)
  return {
    drivers: result.drivers,
    pendingDecisions: result.pendingDecisions,
    radioMessages: result.radioMessages,
    changed: result.closedDecisionIds.length > 0 || result.cancelledPitStopDriverIds.length > 0,
  }
}

/**
 * PREDICADO DE BLOQUEIO (item 4): só decisão pendente VÁLIDA bloqueia.
 * Usado pela UI antes de liberar Play/velocidades/FIM/Oficializar e pelo
 * motor antes de aceitar novas entradas.
 */
export function getBlockingDecision(
  state: Pick<InteractiveRaceSessionState, 'pendingDecisions' | 'drivers' | 'isFinished'>,
): PendingPlayerDecision | null {
  if (state.isFinished) return null
  const driverById = new Map(state.drivers.map((d) => [d.driverId, d]))
  for (const pd of state.pendingDecisions) {
    if (pd.resolved) continue
    const driver = driverById.get(pd.driverId)
    if (!driver || driver.status !== 'FINISHED') continue // órfã/DNF: nunca bloqueia
    // INCIDENT-ALERT-LOCK-01 (30/11/2026) — MEDIDO na HOMOLOG-01, Suzuka, volta 6.
    //
    // DEFEITO: uma decisão INCIDENT_ALERT nasce do motor SEM `options` (é
    // informativa: "BYR rodou no Setor 2 e retornou à pista"). Mesmo assim ela
    // chegava aqui e era devolvida como bloqueante, porque o predicado só olhava
    // `resolved` e o status do piloto. Resultado medido: Play/1x/2x/4x/FIM
    // desabilitados na volta 6/53 e NENHUM painel abrindo — a tela ficava travada
    // sem oferecer saída, exatamente o sintoma relatado pelo dono.
    //
    // REGRA: só bloqueia a decisão que o jogador PODE resolver. Sem opção
    // acionável não há decisão a tomar — logo não há motivo para parar a prova.
    const hasActionableOption = (pd.options || []).length > 0
    if (!hasActionableOption) continue
    return pd
  }
  return null
}
