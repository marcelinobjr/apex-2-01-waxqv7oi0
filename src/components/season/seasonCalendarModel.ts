/**
 * UX-08A — modelo de apresentação do Calendário da Temporada.
 * Não cria regra nova: só lê os eventos já carregados pela SeasonPage e o
 * weekendProgress persistido em cada evento (stagesHistory / currentStage).
 */

import type { SeasonEventRecord } from '@/services/teamManagement'
import type { WeekendProgressState, WeekendStageCode } from '@/services/weekendModel'
import { getWeekendSessions } from '@/services/calendarService'

export type TrailState = 'oficializada' | 'atual' | 'bloqueada' | 'futura'

export interface CalendarTrailItem {
  round: number
  state: TrailState
  isSprint: boolean
}

/**
 * Estado de uma etapa frente à rodada atual da temporada.
 *
 * Fonte de verdade: o estado PERSISTIDO do evento (status). Uma etapa é
 * "bloqueada" quando a sua antecessora ainda não foi oficializada — que é a
 * condição efetiva que o Race Engine impõe (só a etapa current_round pode ser
 * disputada; posteriores a ela ficam indisponíveis até ela ser oficializada).
 * Etapas anteriores à atual sem status COMPLETED (caso de recuperação) ficam
 * como "futura", sem inventar estado.
 */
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
 * Sequência de sessões do fim de semana com o estado PERSISTIDO em
 * weekendProgress.stagesHistory (concluídas) e weekendProgress.currentStage
 * (em andamento). Deriva SEMPRE dos registros: nunca infere conclusão de uma
 * sessão pela existência de uma posterior — GP não iniciado mostra tudo
 * pendente. A ordem vem do contrato de formato (getWeekendSessions), inalterada.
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

/**
 * UX-08A item 4 — janela navegável do calendário: fatia de seis etapas por vez
 * (a última janela pode ser menor), contendo `highlightRound`, com navegação
 * anterior/próxima que não perde acesso a nenhuma etapa. A primeira janela é
 * a que contém a etapa em disputa (currentRound), para o jogador abrir a
 * página já enxergando o presente.
 */
export const CALENDAR_WINDOW_SIZE = 6

export function getCalendarWindowStart(
  totalRounds: number,
  currentRound: number | null,
  highlightRound?: number | null,
): number {
  const first = 1
  const anchor = highlightRound ?? currentRound ?? first
  const starts: number[] = []
  for (let s = first; s <= totalRounds; s += CALENDAR_WINDOW_SIZE) starts.push(s)
  const containing = starts.find((s) => anchor >= s && anchor < s + CALENDAR_WINDOW_SIZE)
  return containing ?? starts[0] ?? first
}

export function isWindowStartValid(
  start: number,
  totalRounds: number,
  currentRound: number | null,
): boolean {
  return start === getCalendarWindowStart(totalRounds, currentRound, null)
}
