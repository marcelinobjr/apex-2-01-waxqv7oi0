/**
 * APEX GP Manager 2.0 — Race Command Client Service (RACE-LIVE-02A)
 *
 * Cliente para envio e sincronização de ordens de equipe aos pilotos com o servidor.
 */

import pb from '@/lib/pocketbase/client'
import type {
  DriverCommand,
  InteractiveRaceSessionState,
  PaceMode,
  RaceStrategyPlan,
} from './raceInteractiveModel'
import type { TyreCompound } from './raceEngine'

export const raceCommandService = {
  /**
   * Envia comando para o servidor validar e registrar recibo canônico
   */
  async sendCommand(
    careerId: string,
    eventId: string,
    driverId: string,
    commandType: 'CALL_BOX' | 'CANCEL_BOX' | 'SET_PACE' | 'RESOLVE_DECISION',
    currentLap: number,
    targetLap: number,
    params: {
      compound?: TyreCompound
      paceMode?: PaceMode
      decisionId?: string
      decisionOptionId?: string
      tyreSetId?: string
    },
  ): Promise<DriverCommand> {
    const idempotencyKey =
      commandType === 'RESOLVE_DECISION' && (params.decisionId || params.decisionOptionId)
        ? `RACE_DECISION_${careerId}_${eventId}_${params.decisionId || driverId}`
        : `CMD_${careerId}_${eventId}_D${driverId}_L${currentLap}_${commandType}_${Date.now()}`

    try {
      const res = await pb.send<{
        success: boolean
        command: DriverCommand
        message: string
      }>('/backend/v1/race/command', {
        method: 'POST',
        body: {
          career_id: careerId,
          event_id: eventId,
          driver_id: driverId,
          command_type: commandType,
          current_lap: currentLap,
          target_lap: targetLap,
          params: {
            compound: params.compound,
            pace_mode: params.paceMode,
            decision_id: params.decisionId,
            decision_option_id: params.decisionOptionId,
            tyre_set_id: params.tyreSetId,
          },
          idempotency_key: idempotencyKey,
        },
      })
      if (res && res.command) {
        return res.command
      }
    } catch (err) {
      console.warn('Fallback local para comando (servidor indisponível ou offline):', err)
    }

    // Fallback defensivo local caso backend não responda
    return {
      id: `local_${Date.now()}`,
      careerId,
      eventId,
      driverId,
      type: commandType,
      createdLap: currentLap,
      targetLap,
      status: 'PENDING',
      params,
      timestamp: new Date().toISOString(),
    }
  },

  /**
   * Salva checkpoint da sessão interativa da corrida no servidor
   * BUG-RACE-SESSION-CONTAMINATION-01: aceita sessionType ('RACE' | 'SPRINT') para segregação estrita
   */
  async saveInteractiveSessionState(
    careerId: string,
    eventId: string,
    sessionState: InteractiveRaceSessionState,
    sessionType?: 'RACE' | 'SPRINT',
  ): Promise<boolean> {
    const resolvedType = sessionType || (sessionState.isSprintRace ? 'SPRINT' : 'RACE')
    try {
      await pb.send('/backend/v1/race/save-session-state', {
        method: 'POST',
        body: {
          career_id: careerId,
          event_id: eventId,
          session_type: resolvedType,
          session_state: sessionState,
        },
      })
      return true
    } catch (err) {
      console.warn(
        'Endpoint de checkpoint do backend falhou, tentando fallback canônico via mergeSeasonEventResults:',
        err,
      )
      try {
        const { mergeSeasonEventResults } = await import('./seasonEventResultsService')
        const patchKey =
          resolvedType === 'SPRINT' ? 'sprintInteractiveState' : 'interactiveSessionState'
        await mergeSeasonEventResults(eventId, {
          [patchKey]: sessionState,
        })
        return true
      } catch (fallbackErr) {
        console.error(
          'Falha crítica ao persistir checkpoint de corrida via fallback canônico:',
          fallbackErr,
        )
        return false
      }
    }
  },

  /**
   * BUG-RACE-SESSION-CONTAMINATION-01: Reparo estrutural da rodada contaminada (ex: R6 Miami)
   * Reverte para SCHEDULED, estorna pontos nos standings e reabre no Grid oficial
   */
  async repairContaminatedRound(
    careerId: string,
    eventId: string,
  ): Promise<{
    success: boolean
    message: string
    code?: string
    event_status?: string
    weekend_stage?: string
  }> {
    try {
      const res = await pb.send<{
        success: boolean
        message: string
        code?: string
        event_status?: string
        weekend_stage?: string
      }>('/backend/v1/race/repair-contaminated-r6', {
        method: 'POST',
        body: {
          career_id: careerId,
          event_id: eventId,
        },
      })
      return res
    } catch (err) {
      console.error('Erro ao executar reparo de contaminação de sessão:', err)
      throw err
    }
  },

  /**
   * RACE-STRATEGY-01: persiste a estratégia pré-corrida confirmada no evento.
   * O Race Engine consome exatamente este plano ao inicializar a sessão interativa.
   */
  async persistStrategyPlan(
    careerId: string,
    eventId: string,
    plan: RaceStrategyPlan,
  ): Promise<RaceStrategyPlan | null> {
    try {
      const res = await pb.send<{ success: boolean; plan: RaceStrategyPlan }>(
        '/backend/v1/race/strategy-plan',
        {
          method: 'POST',
          body: {
            career_id: careerId,
            event_id: eventId,
            plan,
          },
        },
      )
      if (res && res.plan) return res.plan
    } catch (err) {
      console.warn('Fallback local para plano de estratégia (servidor indisponível):', err)
    }
    return null
  },
}
