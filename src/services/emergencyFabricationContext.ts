/**
 * src/services/emergencyFabricationContext.ts
 *
 * APEX 2.01 — E4.3B.2 — DERIVAÇÃO DO CONTEXTO REAL DO GP PARA A
 * FABRICAÇÃO EMERGENCIAL.
 *
 * O servidor (industrial_orders_emergency.js) exige que `request_gp_id`
 * corresponda EXATAMENTE ao "GP operacional efetivo", que ele deriva do
 * estado persistido: evento corrente (status != COMPLETED) da temporada,
 * identificado por `'R' + round`. O cliente NÃO escolhe GP.
 *
 * Esta camada reproduz a MESMA derivação somente para PRÉ-VISUALIZAÇÃO e para
 * permitir a chamada. A autoridade continua sendo o servidor: se derivarmos
 * errado, ele recusa com mensagem pt-BR e nenhum efeito acontece.
 *
 * Também resolve a janela operacional: ela é ABERTA quando existe evento
 * corrente, o fim de semana ainda não começou e não há homologação oficial de
 * resultado (parque fechado).
 *
 * Proibições respeitadas: sem `any`, sem supressão de TypeScript.
 */

import type { EmergencyWindowFacts } from '@/services/emergencyFabricationAvailability'

/**
 * Forma mínima de um evento do calendário usada por esta camada.
 *
 * Declarada estruturalmente (e não importada de teamManagement) por dois
 * motivos: (a) mantém esta camada PURA, sem arrastar o cliente PocketBase;
 * (b) aceita tanto o registro do banco quanto o objeto já normalizado pela
 * tela. Só os campos realmente lidos aqui são exigidos.
 */
export interface EmergencyCalendarEvent {
  round: number
  status: string
  results?: unknown
}

/** Estágios do fim de semana em que a janela emergencial já está FECHADA. */
const WEEKEND_STAGE_MARKERS = [
  'SQ1',
  'SQ2',
  'SQ3',
  'Q1',
  'Q2',
  'Q3',
  'GRID',
  'GRIDSPRINT',
  'SPRINT',
  'CORRIDA',
  'RACE',
  'STRATEGY',
]

/**
 * Escolhe o evento corrente com a MESMA precedência usada nas telas de
 * temporada do projeto (SeasonPage/TeamHubPage): rodada corrente primeiro,
 * depois o primeiro evento não concluído.
 */
export function pickCurrentEvent(params: {
  events: readonly EmergencyCalendarEvent[]
  currentRound: number | null
}): EmergencyCalendarEvent | null {
  const { events, currentRound } = params
  if (!events.length) return null
  if (typeof currentRound === 'number' && Number.isFinite(currentRound)) {
    const byRound = events.find((ev) => ev.round === currentRound && ev.status !== 'COMPLETED')
    if (byRound) return byRound
  }
  const firstOpen = events.find((ev) => ev.status !== 'COMPLETED')
  if (firstOpen) return firstOpen
  if (typeof currentRound === 'number' && Number.isFinite(currentRound)) {
    const byRoundOnly = events.find((ev) => ev.round === currentRound)
    if (byRoundOnly) return byRoundOnly
  }
  return events[0] ?? null
}

/** True quando o resultado oficial do evento já foi homologado. */
export function isResultHomologated(event: EmergencyCalendarEvent | null): boolean {
  if (!event) return false
  const results = event.results as unknown as Record<string, unknown> | undefined
  if (!results) return false
  const homologated = results.homologatedResult
  return Boolean(
    homologated && typeof homologated === 'object' && Object.keys(homologated).length > 0,
  )
}

/**
 * True quando o fim de semana já começou para o evento informado.
 *
 * A homologação de resultado é evidência suficiente de fim de semana
 * concluído. Além dela, os resultados parciais por sessão também indicam que
 * o fim de semana está em andamento — a janela emergencial é ANTERIOR a ele.
 */
export function hasWeekendStarted(event: EmergencyCalendarEvent | null): boolean {
  if (!event) return false
  if (isResultHomologated(event)) return true
  const results = event.results as unknown as Record<string, unknown> | undefined
  if (results) {
    const sessionKeys = [
      'qualifyingResult',
      'sprintQualifyingResult',
      'sprintResult',
      'raceResult',
      'race',
      'qualifying',
      'sprint',
    ]
    for (const key of sessionKeys) {
      const value = results[key]
      if (value && typeof value === 'object' && Object.keys(value).length > 0) return true
    }
  }
  return false
}

/**
 * Deriva o identificador canônico do GP no formato do servidor.
 * Retorna null quando não há evento corrente utilizável.
 */
export function deriveEmergencyGpId(event: EmergencyCalendarEvent | null): string | null {
  if (!event) return null
  const round = Math.floor(Number(event.round))
  if (!Number.isFinite(round) || round <= 0) return null
  return 'R' + round
}

/** Monta o bloco de fatos da janela operacional para o diálogo. */
export function buildEmergencyWindowFacts(params: {
  event: EmergencyCalendarEvent | null
}): EmergencyWindowFacts {
  const { event } = params
  const gpId = deriveEmergencyGpId(event)
  return {
    gpId,
    eventOpen: Boolean(event && event.status !== 'COMPLETED'),
    weekendStarted: hasWeekendStarted(event),
    resultHomologated: isResultHomologated(event),
  }
}

/** Texto curto do estágio do fim de semana, para diagnóstico no diálogo. */
export function describeWeekendMarker(event: EmergencyCalendarEvent | null): string | null {
  if (!event) return null
  const results = event.results as unknown as Record<string, unknown> | undefined
  if (!results) return null
  for (const marker of WEEKEND_STAGE_MARKERS) {
    const key = `${marker.toLowerCase()}Result`
    const value = results[key]
    if (value && typeof value === 'object' && Object.keys(value).length > 0) return marker
  }
  return null
}
