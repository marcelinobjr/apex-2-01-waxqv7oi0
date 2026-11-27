// src/services/userPlaySessionTracker.ts
// APEX GP MANAGER 2.0 — ANLY-01: RASTREADOR DE SESSÃO E HEARTBEAT
//
// Regras obrigatórias do TICKET:
// 8. SESSÃO DE USO: id, user_id, started_at, last_active_at, ended_at, active_seconds, access_period, is_closed.
// 9. SESSION START: ao entrar autenticado, criar/iniciar sessão única para a aba/browser atual.
// 10. HEARTBEAT: periódico a cada 60s para medir presença ativa.
// 10b. Q3-PERF-01 / THROTTLE: gravação em user_play_sessions (PATCH) no máximo a cada
//      ~30s e em marcos relevantes (fim de sessão/estágio, aba oculta). Ticks de tempo
//      continuam acumulados LOCALMENTE a cada heartbeat; só a escrita no servidor é limitada.
// 11. DETECÇÃO DE ATIVIDADE: mouse, click, keyboard, touch, navegação interna. Não envia evento a cada clique — apenas atualiza estado local!
// 12. TIMEOUT DE INATIVIDADE: 5 minutos (300s) sem interação = usuário inativo; parar de somar tempo. Retoma ao voltar a interagir.
// 13. VISIBILITY: document.visibilityState: aba oculta/minimizada não continua contabilizando indefinidamente como tempo ativo.
// 14. FECHAMENTO DA SESSÃO: em logout, fechamento da página (beforeunload/visibilitychange), expiração.
// 19-20. SESSÃO ATRAVESSANDO FAIXAS: divide os blocos de active_seconds proporcionalmente entre MORNING, AFTERNOON e NIGHT.
// 20. IDEMPOTÊNCIA: heartbeats repetidos não contabilizam o mesmo intervalo duas vezes; reload não duplica tempo indevidamente.

import pb from '@/lib/pocketbase/client'
import {
  splitIntervalIntoPeriods,
  determinePreferredPeriod,
  type AccessPeriodBreakdown,
  type UserPlaySessionRecord,
} from './userAnalyticsService'

export const HEARTBEAT_INTERVAL_MS = 60_000 // 60 segundos
export const INACTIVITY_TIMEOUT_MS = 5 * 60_000 // 5 minutos (300 segundos)

// Q3-PERF-01: throttle de gravação (PATCH em user_play_sessions) — no máximo a cada 30s,
// com força imediata em marcos relevantes (fim de sessão/estágio, aba oculta).
export const SESSION_SAVE_THROTTLE_MS = 30_000
let lastSessionSaveAt = 0
let sessionSavePending = false
let sessionSaveTimer: ReturnType<typeof setTimeout> | null = null

export interface SessionTrackerState {
  currentSessionId: string | null
  userId: string | null
  sessionStartedAt: number | null
  lastActivityTimestamp: number
  lastHeartbeatSentAt: number
  accumulatedActiveSeconds: number
  periodBreakdown: AccessPeriodBreakdown
  isActive: boolean
  isDocumentVisible: boolean
}

let activeTrackerState: SessionTrackerState = {
  currentSessionId: null,
  userId: null,
  sessionStartedAt: null,
  lastActivityTimestamp: Date.now(),
  lastHeartbeatSentAt: Date.now(),
  accumulatedActiveSeconds: 0,
  periodBreakdown: {
    morningSeconds: 0,
    afternoonSeconds: 0,
    nightSeconds: 0,
  },
  isActive: true,
  isDocumentVisible: true,
}

let heartbeatTimer: ReturnType<typeof setInterval> | null = null
let isInitialized = false

/**
 * Registra atividade física do usuário (chamado por listeners de eventos locais).
 * NÃO faz chamadas de rede. Atualiza apenas timestamps em memória.
 */
export function recordUserActivity(): void {
  const now = Date.now()
  activeTrackerState.lastActivityTimestamp = now
  activeTrackerState.isActive = true
}

/**
 * Retorna o estado atual do rastreador (para inspeção e testes).
 */
export function getSessionTrackerState(): Readonly<SessionTrackerState> {
  return { ...activeTrackerState }
}

/**
 * Avalia se o usuário está atualmente ativo:
 * - Janela/aba do navegador está visível
 * - Menos de 5 minutos desde a última interação
 */
export function isUserCurrentlyActive(
  now: number = Date.now(),
  state: SessionTrackerState = activeTrackerState,
): boolean {
  if (!state.isDocumentVisible) {
    return false
  }
  const idleMs = now - state.lastActivityTimestamp
  return idleMs <= INACTIVITY_TIMEOUT_MS
}

/**
 * Processa a passagem de um tick de tempo e contabiliza active_seconds
 * se e somente se o usuário estava ativo e a aba estava visível.
 * Divide o tempo pelas faixas horárias de acordo com o intervalo real decorrido.
 */
export function processHeartbeatTick(
  tickNow: number,
  state: SessionTrackerState = activeTrackerState,
): { addedSeconds: number; addedBreakdown: AccessPeriodBreakdown } {
  const wasActive = isUserCurrentlyActive(tickNow, state)

  // Intervalo desde o último heartbeat
  const elapsedMs = Math.max(0, tickNow - state.lastHeartbeatSentAt)
  const elapsedSeconds = Math.min(120, Math.round(elapsedMs / 1000)) // Cap defensivo de 2 minutos por tick

  let addedSeconds = 0
  const addedBreakdown: AccessPeriodBreakdown = {
    morningSeconds: 0,
    afternoonSeconds: 0,
    nightSeconds: 0,
  }

  if (wasActive && elapsedSeconds > 0) {
    addedSeconds = elapsedSeconds
    state.accumulatedActiveSeconds += addedSeconds

    // Divide o intervalo nas faixas
    const sliceStart = new Date(state.lastHeartbeatSentAt)
    const sliceEnd = new Date(tickNow)
    const split = splitIntervalIntoPeriods(sliceStart, sliceEnd)

    state.periodBreakdown.morningSeconds += split.morningSeconds
    state.periodBreakdown.afternoonSeconds += split.afternoonSeconds
    state.periodBreakdown.nightSeconds += split.nightSeconds

    addedBreakdown.morningSeconds = split.morningSeconds
    addedBreakdown.afternoonSeconds = split.afternoonSeconds
    addedBreakdown.nightSeconds = split.nightSeconds
  }

  // Avança o marco do último heartbeat
  state.lastHeartbeatSentAt = tickNow
  state.isActive = wasActive

  return { addedSeconds, addedBreakdown }
}

/**
 * Executa a gravação (PATCH) do heartbeat em user_play_sessions.
 * Chamada apenas pelo throttle — não diretamente pelos ticks.
 */
async function performSessionSave(nowMs: number): Promise<void> {
  lastSessionSaveAt = nowMs
  const { addedSeconds } = processHeartbeatTick(nowMs)
  void addedSeconds // acumulado localmente em activeTrackerState.accumulatedActiveSeconds

  try {
    const pref = determinePreferredPeriod(activeTrackerState.periodBreakdown)
    const payload = {
      last_active_at: new Date(nowMs).toISOString(),
      active_seconds: activeTrackerState.accumulatedActiveSeconds,
      access_period: pref === 'NONE' ? 'MIXED' : pref,
      period_breakdown: activeTrackerState.periodBreakdown,
    }

    await pb.collection('user_play_sessions').update(activeTrackerState.currentSessionId, payload)
  } catch (err) {
    console.warn('[userPlaySessionTracker] Falha no heartbeat (não bloqueante):', err)
  }
}

/**
 * Q3-PERF-01: grava a sessão respeitando o throttle (~30s).
 * - `force = true` (marco relevante: fim de sessão/estágio, aba oculta): grava imediatamente,
 *   cancelando qualquer gravação agendada.
 * - Caso contrário, apenas agenda a gravação para o fim da janela de throttle.
 */
export function recordSessionSaveTrigger(force = false): void {
  const nowMs = Date.now()
  if (!activeTrackerState.currentSessionId || !activeTrackerState.userId) {
    return
  }

  if (force) {
    if (sessionSaveTimer) {
      clearTimeout(sessionSaveTimer)
      sessionSaveTimer = null
    }
    void performSessionSave(nowMs)
    return
  }

  const elapsed = nowMs - lastSessionSaveAt
  if (elapsed >= SESSION_SAVE_THROTTLE_MS) {
    void performSessionSave(nowMs)
    return
  }

  // Já há gravação agendada dentro da janela? Não empilhar.
  if (sessionSavePending) return
  sessionSavePending = true
  sessionSaveTimer = setTimeout(() => {
    sessionSavePending = false
    sessionSaveTimer = null
    void performSessionSave(Date.now())
  }, SESSION_SAVE_THROTTLE_MS - elapsed)
}

/**
 * Envia atualização do heartbeat para o PocketBase se houver uma sessão válida.
 * Q3-PERF-01: agora passa pelo throttle (~30s) — ticks apenas acumulam localmente.
 */
export async function sendHeartbeatToServer(force = false): Promise<void> {
  if (!activeTrackerState.currentSessionId || !activeTrackerState.userId) {
    return
  }

  if (force) {
    // Marco relevante: grava imediatamente, ignorando a janela de throttle.
    if (sessionSaveTimer) {
      clearTimeout(sessionSaveTimer)
      sessionSaveTimer = null
      sessionSavePending = false
    }
    await performSessionSave(Date.now())
    return
  }

  recordSessionSaveTrigger(false)
}

/**
 * Inicia ou restaura a sessão de jogo ativa do usuário logado.
 * Evita abrir múltiplas sessões para o mesmo contexto/browser através de sessionStorage.
 */
export async function startUserPlaySession(userId: string): Promise<string> {
  if (!userId) return ''

  const now = Date.now()
  const nowIso = new Date(now).toISOString()

  // 1. Tentar reutilizar sessão existente do sessionStorage da aba
  let storedSessionId: string | null = null
  try {
    storedSessionId = sessionStorage.getItem('apex_current_play_session_id')
    const storedUserId = sessionStorage.getItem('apex_current_play_session_user')
    if (storedUserId !== userId) {
      storedSessionId = null
    }
  } catch {
    // sessionStorage indisponível
  }

  if (storedSessionId) {
    try {
      const existing = await pb
        .collection('user_play_sessions')
        .getOne<UserPlaySessionRecord>(storedSessionId)
      if (existing && !existing.is_closed && existing.user_id === userId) {
        // Retoma a sessão existente
        activeTrackerState = {
          currentSessionId: existing.id,
          userId,
          sessionStartedAt: new Date(existing.started_at).getTime(),
          lastActivityTimestamp: now,
          lastHeartbeatSentAt: now,
          accumulatedActiveSeconds: existing.active_seconds || 0,
          periodBreakdown: existing.period_breakdown || {
            morningSeconds: 0,
            afternoonSeconds: 0,
            nightSeconds: 0,
          },
          isActive: true,
          isDocumentVisible:
            typeof document !== 'undefined' ? document.visibilityState === 'visible' : true,
        }
        return existing.id
      }
    } catch {
      // Sessão remota não encontrada, criará uma nova
    }
  }

  // 2. Cria nova sessão no PocketBase
  try {
    const initialBreakdown: AccessPeriodBreakdown = {
      morningSeconds: 0,
      afternoonSeconds: 0,
      nightSeconds: 0,
    }
    const created = await pb.collection('user_play_sessions').create<UserPlaySessionRecord>({
      user_id: userId,
      started_at: nowIso,
      last_active_at: nowIso,
      active_seconds: 0,
      access_period: 'MIXED',
      period_breakdown: initialBreakdown,
      is_closed: false,
    })

    activeTrackerState = {
      currentSessionId: created.id,
      userId,
      sessionStartedAt: now,
      lastActivityTimestamp: now,
      lastHeartbeatSentAt: now,
      accumulatedActiveSeconds: 0,
      periodBreakdown: initialBreakdown,
      isActive: true,
      isDocumentVisible:
        typeof document !== 'undefined' ? document.visibilityState === 'visible' : true,
    }

    try {
      sessionStorage.setItem('apex_current_play_session_id', created.id)
      sessionStorage.setItem('apex_current_play_session_user', userId)
    } catch {
      // sessionStorage indisponível
    }

    return created.id
  } catch (err) {
    console.warn('[userPlaySessionTracker] Falha ao iniciar sessão no PocketBase:', err)
    return ''
  }
}

/**
 * Encerra a sessão ativa do usuário (logout, fechamento de janela, etc.)
 */
export async function closeUserPlaySession(): Promise<void> {
  if (!activeTrackerState.currentSessionId || !activeTrackerState.userId) {
    return
  }

  const nowMs = Date.now()
  processHeartbeatTick(nowMs)

  const sessionId = activeTrackerState.currentSessionId
  const nowIso = new Date(nowMs).toISOString()
  const pref = determinePreferredPeriod(activeTrackerState.periodBreakdown)

  // Q3-PERF-01: cancela qualquer gravação throttled pendente — o fechamento grava direto abaixo.
  if (sessionSaveTimer) {
    clearTimeout(sessionSaveTimer)
    sessionSaveTimer = null
    sessionSavePending = false
  }
  lastSessionSaveAt = nowMs

  try {
    await pb.collection('user_play_sessions').update(sessionId, {
      ended_at: nowIso,
      last_active_at: nowIso,
      active_seconds: activeTrackerState.accumulatedActiveSeconds,
      access_period: pref === 'NONE' ? 'MIXED' : pref,
      period_breakdown: activeTrackerState.periodBreakdown,
      is_closed: true,
    })
  } catch (err) {
    console.warn('[userPlaySessionTracker] Falha ao encerrar sessão no servidor:', err)
  } finally {
    try {
      sessionStorage.removeItem('apex_current_play_session_id')
      sessionStorage.removeItem('apex_current_play_session_user')
    } catch {
      // ignore
    }

    activeTrackerState.currentSessionId = null
    activeTrackerState.userId = null
  }
}

/**
 * Inicializa os ouvintes globais de DOM (visibilidade, atividade, beforeunload).
 * Deve ser chamado apenas uma vez no bootstrap do app.
 */
export function initializeSessionTracker(
  onTick?: () => void,
  intervalMs: number = HEARTBEAT_INTERVAL_MS,
): () => void {
  if (isInitialized || typeof window === 'undefined') {
    return () => {}
  }
  isInitialized = true

  // 1. Ouvintes de interação física do usuário
  const activityEvents: Array<keyof WindowEventMap> = [
    'click',
    'keydown',
    'touchstart',
    'mousemove',
    'scroll',
  ]

  // Throttled event listener para não engargalar a UI
  let lastEventThrottled = 0
  const handleUserEvent = () => {
    const now = Date.now()
    if (now - lastEventThrottled > 2000) {
      lastEventThrottled = now
      recordUserActivity()
    }
  }

  for (const ev of activityEvents) {
    window.addEventListener(ev, handleUserEvent, { passive: true })
  }

  // 2. Ouvinte de visibilidade da página
  const handleVisibilityChange = () => {
    const isVisible = document.visibilityState === 'visible'
    activeTrackerState.isDocumentVisible = isVisible
    if (isVisible) {
      // Ao voltar, registra retorno da atividade
      recordUserActivity()
    } else {
      // Ao ocultar a página, aciona um heartbeat imediato para persistir o tempo até o instante da saída
      // Q3-PERF-01: marco relevante — força a gravação imediata (ignora throttle de ~30s).
      void sendHeartbeatToServer(true)
    }
  }
  document.addEventListener('visibilitychange', handleVisibilityChange)

  // 3. Ouvinte de fechamento da página
  const handleBeforeUnload = () => {
    void closeUserPlaySession()
  }
  window.addEventListener('beforeunload', handleBeforeUnload)

  // 4. Timer do Heartbeat periódico
  if (heartbeatTimer) clearInterval(heartbeatTimer)
  heartbeatTimer = setInterval(() => {
    // Q3-PERF-01: cada tick acumula tempo localmente e a gravação no servidor
    // passa pelo throttle (~30s). Marcos relevantes (fim de estágio/sessão) chamam
    // recordSessionSaveTrigger(true)/sendHeartbeatToServer(true) — gravação imediata.
    void sendHeartbeatToServer()
    if (onTick) onTick()
  }, intervalMs)

  return () => {
    for (const ev of activityEvents) {
      window.removeEventListener(ev, handleUserEvent)
    }
    document.removeEventListener('visibilitychange', handleVisibilityChange)
    window.removeEventListener('beforeunload', handleBeforeUnload)
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer)
      heartbeatTimer = null
    }
    isInitialized = false
  }
}
