import { ChevronLeft, ChevronRight, Flag, Trophy } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  buildCalendarTrail,
  CALENDAR_WINDOW_SIZE,
  getCalendarSummary,
  getCalendarWindowStart,
  getTrailState,
  getWeekendSessionTrail,
  type TrailState,
} from '@/components/season/seasonCalendarModel'
import type { SeasonEventRecord } from '@/services/teamManagement'
import type { SeasonRecord } from '@/services/teamManagement'

interface SeasonCalendarOverviewProps {
  season: SeasonRecord
  events: SeasonEventRecord[]
  onSimulate: (ev: SeasonEventRecord) => void
  onAdjust: () => void
}

const STATE_LABEL: Record<TrailState, string> = {
  oficializada: 'Oficializada',
  atual: 'Em disputa',
  bloqueada: 'Bloqueada',
  futura: 'Futura',
}

const STATE_CLASS: Record<TrailState, string> = {
  oficializada: 'stc-trail-dot--done',
  atual: 'stc-trail-dot--current',
  bloqueada: 'stc-trail-dot--locked',
  futura: 'stc-trail-dot--future',
}

const SESSION_STATE_LABEL = {
  concluida: 'Concluída',
  em_andamento: 'Em andamento',
  pendente: 'Pendente',
} as const

/**
 * UX-08A item 4 — Calendário interativo em janela de seis etapas: trilha
 * numerada 01–24 + conjunto navegável de cartões. A trilha seleciona e destaca
 * a etapa; a navegação por conjuntos não perde acesso a nenhuma etapa. Estados
 * dos cartões e resultados oficiais preservados; etapas futuras/bloqueadas
 * são renderizadas compactas, sem ações.
 */
export function SeasonCalendarOverview({
  season,
  events,
  onSimulate,
  onAdjust,
}: SeasonCalendarOverviewProps) {
  const currentRound = season.current_round
  const trail = buildCalendarTrail(events, currentRound)
  const summary = getCalendarSummary(events, currentRound, season.total_rounds || events.length)
  const defaultStart = getCalendarWindowStart(trail.length, summary.currentRound, null)
  const [windowStart, setWindowStart] = useState(defaultStart)
  const [selectedRound, setSelectedRound] = useState<number | null>(summary.currentRound)

  const windowEvents = events
    .filter((ev) => ev.round >= windowStart && ev.round < windowStart + CALENDAR_WINDOW_SIZE)
    .sort((a, b) => a.round - b.round)

  const canPrev = windowStart > 1
  const canNext = windowStart + CALENDAR_WINDOW_SIZE <= trail.length
  const windowLabel = `${String(windowStart).padStart(2, '0')}–${String(
    Math.min(windowStart + CALENDAR_WINDOW_SIZE - 1, trail.length),
  ).padStart(2, '0')}`

  return (
    <section aria-labelledby="season-calendar-title" className="stc-calendar space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="season-calendar-title" className="text-lg font-extrabold tracking-tight">
          <Flag className="inline w-4 h-4 mr-1.5 -mt-0.5 text-primary" aria-hidden="true" />
          Calendário da Temporada {season.year}
        </h2>
        <p className="text-xs font-mono text-muted-foreground flex items-center gap-3">
          <span>
            <strong className="text-foreground">{summary.officialized}</strong>/{summary.total}{' '}
            oficializadas
          </span>
          {summary.sprintTotal > 0 && (
            <span className="flex items-center gap-1">
              <Trophy className="w-3 h-3 text-amber-400" aria-hidden="true" />
              {summary.sprintDone}/{summary.sprintTotal} sprints
            </span>
          )}
        </p>
      </header>

      {/* Trilha numerada 01–N das 24 etapas */}
      <ol
        className="stc-trail flex flex-wrap items-center gap-1"
        aria-label="Trilha das etapas da temporada"
      >
        {trail.map((item) => {
          const ev = events.find((e) => e.round === item.round)
          const isSel = selectedRound === item.round
          return (
            <li key={item.round}>
              <button
                type="button"
                onClick={() => {
                  setSelectedRound(item.round)
                  const start = getCalendarWindowStart(
                    trail.length,
                    summary.currentRound,
                    item.round,
                  )
                  setWindowStart(start)
                }}
                title={`Etapa ${item.round} — ${STATE_LABEL[item.state]}${
                  item.isSprint ? ' · Sprint' : ''
                }`}
                aria-current={isSel ? 'true' : undefined}
                className={cn(
                  'stc-trail-dot',
                  STATE_CLASS[item.state],
                  isSel && 'stc-trail-dot--selected',
                )}
              >
                {String(item.round).padStart(2, '0')}
                {item.isSprint && (
                  <span aria-hidden="true" className="stc-trail-sprint">
                    S
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ol>

      {/* Navegação da janela de seis etapas */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-mono text-muted-foreground">
          Etapas <strong className="text-foreground">{windowLabel}</strong>
        </p>
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            disabled={!canPrev}
            onClick={() => setWindowStart(Math.max(1, windowStart - CALENDAR_WINDOW_SIZE))}
            aria-label="Conjunto de etapas anterior"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Anterior</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!canNext}
            onClick={() =>
              setWindowStart(Math.min(trail.length, windowStart + CALENDAR_WINDOW_SIZE))
            }
            aria-label="Próximo conjunto de etapas"
          >
            <span className="hidden sm:inline">Próximo</span>
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Cartões da janela corrente */}
      <div className="stc-calendar-grid grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {windowEvents.map((ev) => {
          const st = getTrailState(ev, currentRound)
          const isSel = selectedRound === ev.round
          const wp = getWeekendSessionTrail(ev)
          const compact = st === 'futura' || st === 'bloqueada'
          return (
            <article
              key={ev.id}
              aria-label={`Etapa ${ev.round} — ${ev.track_name}`}
              className={cn(
                'stc-gp-card rounded-xl border bg-card/60 p-3.5 flex flex-col gap-2.5',
                st === 'oficializada' && 'stc-gp-card--done',
                st === 'atual' && 'stc-gp-card--current',
                compact && 'stc-gp-card--compact',
                isSel && 'stc-gp-card--selected',
              )}
            >
              <header className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-mono text-[10px] text-muted-foreground">
                    ETAPA {String(ev.round).padStart(2, '0')}
                    {ev.weekend_format === 'SPRINT' && (
                      <span className="ml-1.5 text-amber-400 font-bold">· SPRINT</span>
                    )}
                  </p>
                  <h3 className="text-sm font-extrabold leading-tight truncate">{ev.track_name}</h3>
                </div>
                <Badge
                  variant="outline"
                  className={cn(
                    'text-[10px] shrink-0 font-mono',
                    st === 'oficializada' && 'border-emerald-500/40 text-emerald-400',
                    st === 'atual' && 'border-cyan-400/60 text-cyan-300',
                    st === 'bloqueada' && 'border-border/40 text-muted-foreground',
                    st === 'futura' && 'border-border/40 text-muted-foreground',
                  )}
                >
                  {STATE_LABEL[st]}
                </Badge>
              </header>

              {st === 'oficializada' && (
                <ul
                  className="stc-session-trail flex flex-wrap gap-1"
                  aria-label="Sessões do fim de semana"
                >
                  {wp.items.map((s) => (
                    <li
                      key={s.code}
                      className={cn(
                        'stc-session-chip',
                        s.state === 'concluida' && 'stc-session-chip--done',
                        s.state === 'em_andamento' && 'stc-session-chip--running',
                      )}
                      title={SESSION_STATE_LABEL[s.state]}
                    >
                      {s.name}
                    </li>
                  ))}
                </ul>
              )}

              {st === 'atual' && (
                <p className="text-xs text-muted-foreground">
                  {wp.started
                    ? 'Fim de semana em andamento — retome no painel acima.'
                    : 'Fim de semana ainda não iniciado.'}
                </p>
              )}

              {!compact && (
                <div className="mt-auto flex items-center gap-1.5 pt-1">
                  {st === 'atual' && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs font-bold border-amber-500/50 text-amber-400 hover:bg-amber-500/10"
                      onClick={() => onSimulate(ev)}
                    >
                      Simular
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs font-medium"
                    onClick={onAdjust}
                  >
                    Detalhes
                  </Button>
                </div>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}
