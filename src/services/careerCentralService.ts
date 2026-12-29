/**
 * APEX_21 / R02-R03 — CENTRAL DE CARREIRA: leitura e avanço do relógio.
 *
 * Regras desta camada:
 *  - NÃO decide fase, NÃO processa esporte e NÃO inventa data. Toda autoridade
 *    é o backend (/backend/v1/career/clock e /advance), que lê `career_state`
 *    e `seasons`/`season_events` canônicos.
 *  - NUNCA usa a data do aparelho como data do jogo.
 *  - Nenhum valor é sintetizado: campo ausente vira estado "indisponível" com
 *    motivo, jamais zero, sucesso ou GP fictício.
 */
import pb from '@/lib/pocketbase/client'
import { careerService, type CareerRecord } from '@/services/career'

export type CareerPhase =
  | 'PRE_SEASON'
  | 'BETWEEN_GPS'
  | 'GP_PREP'
  | 'WEEKEND'
  | 'POST_GP'
  | 'SEASON_END'
  | 'UNKNOWN'

export interface AgendaItem {
  id: string
  date: string
  kind: string
  title: string
  ownerModule: string
  actionRoute: string
  status: 'DONE' | 'CURRENT' | 'PLANNED' | string
  mandatory: boolean
  refId: string
  meta?: {
    round?: number
    circuitId?: string
    format?: string
    /** ESPORTIVO (GP) ou GESTAO (P&D, obra, contrato). */
    type?: 'ESPORTIVO' | 'GESTAO'
    /** Linha de apoio do item de gestão (peça, nível, temporada). */
    detail?: string
  }
}

export interface CareerClock {
  careerId: string
  seasonYear: number
  seasonId: string
  gameDate: string
  derived: boolean
  /**
   * O que está GRAVADO em `career_state.game_date`. Difere de `gameDate` quando
   * o esporte já andou além do último avanço manual e a data foi reconciliada
   * (CLOCK-RECONCILE-01, 27/12/2026). Serve para a tela poder explicar a data.
   */
  storedGameDate?: string
  /** `true` quando `gameDate` foi corrigida para a rodada corrente. */
  dateReconciled?: boolean
  phase: CareerPhase
  currentRound: number
  totalRounds: number
  eventId: string
  weekendStage: string
  weekendFormat: string
  /** APEX_21 / R05 — próxima sessão do fim de semana (vazia no fim: pódio). */
  nextStage: string
  /** Rótulo desta sessão em pt-BR, pronto para a tela. */
  nextStageLabel: string
  /** Posição da próxima sessão na sequência (0-based; −1 sem sequência). */
  stageIndex: number
  /** Tamanho da sequência do formato (convencional 11, sprint 15). */
  stageTotal: number
  homologatedRounds: number
  blocked: boolean
  blockedReason: string
  blockedRoute: string
  nextEvent: AgendaItem | null
  agenda: AgendaItem[]
  /**
   * Plano do fim de semana por dia (quinta a domingo), com as sessões de cada
   * dia vindas do formato real da rodada (season_events.weekend_format).
   */
  weekendPlan?: Array<{
    date: string
    label: string
    stages: string[]
    isCurrent: boolean
  }>
  /**
   * CLOCK-STAGE-SYNC (30/12/2026): etapa do fim de semana que puxou a data para
   * o dia canônico (vazia quando a data veio da gravação ou reconciliação normal).
   * A tela usa para explicar "a data acompanhou a etapa Corrida (domingo)".
   */
  gameDateSyncedFromStage?: string
  calendarAvailable: boolean
  lastAdvanceAt: string
  lastAdvanceKind: string
}

export interface CentralState {
  status: 'ok' | 'sem-carreira' | 'sem-estado' | 'sem-calendario' | 'erro'
  career: CareerRecord | null
  clock: CareerClock | null
  motivo: string
}

export interface AdvanceResult {
  ok: boolean
  reason?: string
  message?: string
  route?: string
  alreadyApplied?: boolean
  from?: string
  to?: string
  clock?: CareerClock
}

function apiBase(): string {
  return pb.baseUrl.replace(/\/$/, '')
}

function authHeaders(): Record<string, string> {
  const token = pb.authStore.token
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: token } : {}),
  }
}

/** Sem sessão válida não existe carreira ativa. */
function requireSession(): boolean {
  return typeof window !== 'undefined' && pb.authStore.isValid
}

export async function fetchCareerClock(careerId: string): Promise<CareerClock> {
  const res = await fetch(
    `${apiBase()}/backend/v1/career/clock?career_id=${encodeURIComponent(careerId)}`,
    { headers: authHeaders() },
  )
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = (data && (data.message || data.error)) || `Falha ao ler o relógio (${res.status})`
    throw new Error(msg)
  }
  return data as CareerClock
}

/**
 * Estado completo da Central. A carreira ativa vem do mecanismo canônico
 * (careerService.getActiveCareer), que valida a posse no backend — nunca de
 * parâmetro de URL ou localStorage isolado.
 */
export async function loadCentralState(): Promise<CentralState> {
  if (!requireSession()) {
    return {
      status: 'sem-carreira',
      career: null,
      clock: null,
      motivo: 'Entre na sua conta para ver a Central de Carreira.',
    }
  }

  let career: CareerRecord | null = null
  try {
    career = await careerService.getActiveCareer()
  } catch (e) {
    return {
      status: 'erro',
      career: null,
      clock: null,
      motivo:
        'Não foi possível carregar suas carreiras: ' + (e instanceof Error ? e.message : String(e)),
    }
  }

  if (!career) {
    return {
      status: 'sem-carreira',
      career: null,
      clock: null,
      motivo: 'Você ainda não tem carreira ativa. Crie ou selecione uma para começar.',
    }
  }

  let clock: CareerClock
  try {
    clock = await fetchCareerClock(career.id)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const semEstado = /career_state|sem estado/i.test(msg)
    return {
      status: semEstado ? 'sem-estado' : 'erro',
      career,
      clock: null,
      motivo: msg,
    }
  }

  if (!clock.calendarAvailable) {
    return {
      status: 'sem-calendario',
      career,
      clock,
      motivo:
        'Esta carreira não tem calendário congelado, então não há agenda a projetar. ' +
        'Os dados esportivos existentes continuam válidos.',
    }
  }

  return { status: 'ok', career, clock, motivo: '' }
}

/** Avança a data pelo backend, com idempotência. */
export async function advanceCareerClock(
  careerId: string,
  kind: 'DAY' | 'EVENT' | 'GP',
): Promise<AdvanceResult> {
  const res = await fetch(`${apiBase()}/backend/v1/career/advance`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ career_id: careerId, kind }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    return {
      ok: false,
      reason: data?.reason || 'HTTP_ERROR',
      message: data?.message || `Falha ao avançar (${res.status})`,
    }
  }
  return data as AdvanceResult
}

/** Rótulo da fase em português, para o cabeçalho da Central. */
export function phaseLabel(phase: CareerPhase): string {
  switch (phase) {
    case 'PRE_SEASON':
      return 'Pré-temporada'
    case 'BETWEEN_GPS':
      return 'Intervalo entre GPs'
    case 'GP_PREP':
      return 'Preparação de GP'
    case 'WEEKEND':
      return 'Fim de semana de corrida'
    case 'POST_GP':
      return 'Pós-GP'
    case 'SEASON_END':
      return 'Encerramento anual'
    default:
      return 'Momento não identificado'
  }
}

/** Data do jogo em pt-BR. Recebe AAAA-MM-DD e não sofre fuso do aparelho. */
export function formatGameDate(iso: string): string {
  if (!iso) return '—'
  const parts = iso.split('-')
  if (parts.length !== 3) return iso
  const d = Number(parts[2])
  const m = Number(parts[1])
  const meses = [
    'janeiro',
    'fevereiro',
    'março',
    'abril',
    'maio',
    'junho',
    'julho',
    'agosto',
    'setembro',
    'outubro',
    'novembro',
    'dezembro',
  ]
  if (!m || m < 1 || m > 12) return iso
  return `${d} de ${meses[m - 1]} de ${parts[0]}`
}

/** Dia da semana de uma data do jogo (UTC, sem fuso local). */
export function gameWeekday(iso: string): string {
  if (!iso) return ''
  const parts = iso.split('-')
  if (parts.length !== 3) return ''
  const d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])))
  return ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][d.getUTCDay()]
}

/**
 * CLOCK-HEADER-DATE — data compacta para o cabeçalho global: "sex 24 abr 2026".
 * Mesma regra de fuso das demais (UTC por partes, nunca a data do aparelho).
 */
export function formatGameDateCompact(iso: string): string {
  if (!iso) return ''
  const parts = iso.split('-')
  if (parts.length !== 3) return ''
  const d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])))
  if (Number.isNaN(d.getTime())) return ''
  const dias = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
  const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
  return `${dias[d.getUTCDay()]} ${Number(parts[2])} ${meses[Number(parts[1]) - 1]} ${parts[0]}`
}

/**
 * Relógio da carreira ativa para o cabeçalho global. Leitura tolerante: sem
 * sessão, sem carreira ou sem career_state devolve null — o cabeçalho não
 * renderiza data nenhuma (nem zero, nem data falsa).
 */
export async function fetchHeaderClock(): Promise<CareerClock | null> {
  if (!requireSession()) return null
  let career: CareerRecord | null = null
  try {
    career = await careerService.getActiveCareer()
  } catch {
    return null
  }
  if (!career) return null
  try {
    return await fetchCareerClock(career.id)
  } catch {
    return null
  }
}
