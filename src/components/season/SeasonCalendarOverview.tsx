import '@/components/season/season-calendar.css'
import type { SeasonEventRecord } from '@/services/teamManagement'
import {
  buildCalendarTrail,
  getCalendarSummary,
  getWeekendSessionTrail,
  type TrailState,
  type SessionState,
} from '@/components/season/seasonCalendarModel'

interface SeasonCalendarOverviewProps {
  currentRound: number
  totalRounds: number
  events: SeasonEventRecord[]
  currentEvent?: SeasonEventRecord
}

const TRAIL_LABEL: Record<TrailState, string> = {
  oficializada: 'oficializada',
  atual: 'etapa atual',
  futura: 'futura',
  bloqueada: 'bloqueada, aguardando etapa anterior',
}

const SESSION_LABEL: Record<SessionState, string> = {
  concluida: 'concluída',
  em_andamento: 'em andamento',
  pendente: 'pendente',
}

/**
 * UX-08A — trilha 01–N das etapas, linha de resumo e sequência de sessões do
 * fim de semana em andamento. Só apresenta dados já carregados pela página.
 */
export function SeasonCalendarOverview({
  currentRound,
  totalRounds,
  events,
  currentEvent,
}: SeasonCalendarOverviewProps) {
  const trail = buildCalendarTrail(events, currentRound)
  const summary = getCalendarSummary(events, currentRound, totalRounds)
  const sessionTrail = currentEvent ? getWeekendSessionTrail(currentEvent) : null

  return (
    <section aria-label="Resumo do calendário" className="stc-wrap">
      <dl className="stc-summary">
        <div className="stc-stat">
          <dt>Etapas oficializadas</dt>
          <dd>
            {summary.officialized} / {summary.total}
          </dd>
        </div>
        <div className="stc-stat">
          <dt>Disponível agora</dt>
          <dd>
            {summary.currentRound !== null ? `Etapa ${summary.currentRound} disponível` : 'Nenhuma'}
          </dd>
        </div>
        <div className="stc-stat">
          <dt>Eventos Sprint</dt>
          <dd>
            {summary.sprintTotal}
            <span className="stc-stat-note"> · {summary.sprintDone} já disputados</span>
          </dd>
        </div>
        <div className="stc-stat">
          <dt>Cota de novatos em TL</dt>
          <dd>
            <a href="#cota-novatos-tl" className="stc-link">
              Consultar registros de treinos livres
            </a>
          </dd>
        </div>
      </dl>

      <nav aria-label="Trilha numerada das etapas" className="stc-trail-nav">
        <ol className="stc-trail">
          {trail.map((item) => (
            <li key={item.round}>
              <a
                href={`#etapa-${item.round}`}
                data-state={item.state}
                aria-label={`Etapa ${String(item.round).padStart(2, '0')}${item.isSprint ? ', Sprint' : ''}, ${TRAIL_LABEL[item.state]}`}
                className="stc-step"
              >
                {String(item.round).padStart(2, '0')}
              </a>
            </li>
          ))}
        </ol>
        <p className="stc-legend">
          <span className="stc-legend-item" data-state="oficializada">
            Oficializada
          </span>
          <span className="stc-legend-item" data-state="atual">
            Atual
          </span>
          <span className="stc-legend-item" data-state="bloqueada">
            Aguardando etapa
          </span>
        </p>
      </nav>

      {currentEvent && sessionTrail && (
        <div className="stc-sessions" aria-label="Sessões do fim de semana">
          <h3 className="stc-sessions-title">
            Etapa {String(currentEvent.round).padStart(2, '0')} · {currentEvent.track_name}
            <span className="stc-sessions-status">
              {sessionTrail.started ? 'Fim de semana em andamento' : 'Fim de semana não iniciado'}
            </span>
          </h3>
          <ol className="stc-session-list">
            {sessionTrail.items.map((s) => (
              <li
                key={`${s.code}-${s.name}`}
                className="stc-session"
                data-state={s.state}
                aria-label={`${s.name}: ${SESSION_LABEL[s.state]}`}
              >
                <span className="stc-session-code">{s.code}</span>
                <span className="stc-session-state">{SESSION_LABEL[s.state]}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}
