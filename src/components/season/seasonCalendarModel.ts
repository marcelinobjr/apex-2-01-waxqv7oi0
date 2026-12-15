/**
 * UX-08A — modelo de apresentação do Calendário da Temporada.
 * Não cria regra nova: só lê os eventos já carregados pela SeasonPage e o
 * weekendProgress persistido em cada evento (stagesHistory / currentStage).
 */

import type { SeasonEventRecord } from '@/services/teamManagement'
import type { WeekendProgressState, WeekendStageCode } from '@/services/weekendModel'
import { getWeekendSessions } from '@/services/calendarService'

export type TrailState = 'oficializada' | 'atual' | 'futura' | 'bloqueada'

export interface CalendarTrailItem {
  round: number
  state: TrailState
  isSprint: boolean
}

/** Estado de uma etapa frente à rodada atual da temporada. */
export function getTrailState(ev: SeasonEventRecord, currentRound: number): TrailState {
  if (ev.status === 'COMPLETED') return 'oficializada'
  if (ev.round === currentRound) return 'atual'
  if (ev.round > currentRound) return 'bloqueada'
  return 'futura'
}

/** Trilha numerada 01–N das etapas, ordenada pelo número da rodada. */
export function buildCalendarTrail(
  events: SeasonEventRecord[],
  currentRound: number,
): CalendarTrailItem[] {
  return [...events]
    .sort((a, b) => a.round - b.round)
    .map((ev) => ({
      round: ev.round,
      state: getTrailState(ev, currentRound),
      isSprint: ev.weekend_format === 'SPRINT',
    }))
}

export interface CalendarSummary {
  officialized: number
  total: number
  currentRound: number | null
  sprintTotal: number
  sprintDone: number
}

/** Contadores da linha de resumo, lidos dos eventos reais da carreira. */
export function getCalendarSummary(
  events: SeasonEventRecord[],
  currentRound: number,
  totalRounds: number,
): CalendarSummary {
  const sprints = events.filter((ev) => ev.weekend_format === 'SPRINT')
  const current = events.find((ev) => ev.round === currentRound && ev.status !== 'COMPLETED')
  return {
    officialized: events.filter((ev) => ev.status === 'COMPLETED').length,
    total: totalRounds,
    currentRound: current ? current.round : null,
    sprintTotal: sprints.length,
    sprintDone: sprints.filter((ev) => ev.status === 'COMPLETED').length,
  }
}

export type SessionState = 'concluida' | 'em_andamento' | 'pendente'

export interface SessionTrailItem {
  code: string
  name: string
  state: SessionState
}

export interface WeekendSessionTrail {
  /** true quando o fim de semana já tem weekendProgress persistido. */
  started: boolean
  items: SessionTrailItem[]
}

/**
 * Sequência de sessões do fim de semana com o estado persistido em
 * weekendProgress.stagesHistory (concluídas) e weekendProgress.currentStage (em andamento).
 * A ordem vem do contrato de formato (getWeekendSessions), inalterada.
 */
export function getWeekendSessionTrail(ev: SeasonEventRecord): WeekendSessionTrail {
  const raw = ev.results?.weekendProgress
  const progress =
    raw && typeof raw === 'object' && 'stagesHistory' in raw
      ? (raw as Partial<WeekendProgressState>)
      : undefined
  const doneStages = new Set<string>(
    (progress?.stagesHistory ?? []).map((entry) => String(entry.stage)),
  )
  const currentStage: WeekendStageCode | undefined = progress?.currentStage

  const sessions =
    ev.sessions_planned && ev.sessions_planned.length > 0
      ? ev.sessions_planned
      : getWeekendSessions(ev.weekend_format || 'CONVENTIONAL')

  const items: SessionTrailItem[] = sessions.map((s) => {
    let state: SessionState = 'pendente'
    if (doneStages.has(s.code)) state = 'concluida'
    else if (progress && currentStage === s.code) state = 'em_andamento'
    return { code: s.code, name: s.name, state }
  })

  return { started: Boolean(progress), items }
}
