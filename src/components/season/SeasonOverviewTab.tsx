/**
 * UX-08 — Visão geral da página Temporada (composição da prancha aprovada).
 *
 * Missão exclusivamente de apresentação: NADA aqui muda motor esportivo,
 * contratos, rotas, resultados, persistência ou gates. Tudo o que este
 * componente mostra é derivado dos dados persistidos (season/events +
 * weekendProgress), sem inventar informação:
 *  - GP ativo/próximo como protagonista (reuso do SeasonNextGpPanel — sem
 *    Ajustes/Detalhes; a abertura do circuito segue pelo onOpenCircuit);
 *  - grid de 2 colunas: ESQUERDA fotografia + história do circuito
 *    (SeasonCircuitHistoryPanel); DIREITA painel técnico do próximo GP
 *    (SeasonNextGpTechPanel) e, abaixo dele, o histórico do GP na carreira
 *    (SeasonGpCareerHistoryTable);
 *  - programação do fim de semana montada do formato real da etapa
 *    (getWeekendSessions) cruzada com o estado persistido
 *    (getWeekendSessionTrail — stagesHistory/currentStage);
 *  - janela navegável de 6 etapas (getCalendarWindowStart/buildCalendarTrail);
 *  - cota de novatos compacta com os dados reais (RookieQuotaTrackerCard intacto);
 *  - recuperação de fim de semana (WeekendStateRecoveryPanel) preservada.
 *
 * Tipagem canônica: SeasonRecord/SeasonEventRecord de services/teamManagement;
 * CareerRecord/CareerStateRecord de services/career.
 */

import { useMemo, useState } from 'react'
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  Lock,
  PlayCircle,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { SeasonRecord, SeasonEventRecord } from '@/services/teamManagement'
import type { CareerRecord, CareerReceiptRecord, CareerStateRecord } from '@/services/career'
import { circuits } from '@/data/game'
import { getWeekendSessions } from '@/services/calendarService'
import { SeasonNextGpPanel } from './SeasonNextGpPanel'
import { SeasonCircuitHistoryPanel } from './SeasonCircuitHistoryPanel'
import { SeasonNextGpTechPanel, type WeekendSessionDisplayItem } from './SeasonNextGpTechPanel'
import { SeasonGpCareerHistoryTable } from './SeasonGpCareerHistoryTable'
import { WeekendStateRecoveryPanel } from './WeekendStateRecoveryPanel'
import { RookieQuotaCompactCard } from './RookieQuotaCompactCard'
import {
  CALENDAR_WINDOW_SIZE,
  buildCalendarTrail,
  getCalendarSummary,
  getCalendarWindowStart,
  getWeekendSessionTrail,
  type TrailState,
} from './seasonCalendarModel'

type Season = SeasonRecord
type SeasonEvent = SeasonEventRecord

export interface SeasonOverviewTabProps {
  season: Season
  events: SeasonEvent[]
  /** Etapa ativa/próxima (mesma heurística da SeasonPage). */
  currentEvent: SeasonEvent | null
  /** Contexto da carreira — repassado aos painéis regulamentares existentes. */
  career: CareerRecord
  careerState?: CareerStateRecord | null
  receipts?: Array<CareerReceiptRecord | Record<string, unknown>>
  onOpenWeekend: (ev: SeasonEvent) => void
  onOpenResult: (ev: SeasonEvent) => void
  onSimulate: (ev: SeasonEvent) => void
  /** Navegação para a aba Calendário (CTA "Ver calendário completo"). */
  onVerCalendario: () => void
  onOpenCircuit: (ev: SeasonEvent) => void
  /** Chamado quando a recuperação de fim de semana repara um estado. */
  onStateRepaired?: () => void
}

/** Metadados de apresentação por estado — ícone E texto, nunca só cor. */
const TRAIL_STATE_META: Record<
  TrailState,
  { label: string; icon: typeof CheckCircle2; cls: string }
> = {
  oficializada: { label: 'Oficializada', icon: CheckCircle2, cls: 'stc-state--officialized' },
  atual: { label: 'Em andamento', icon: Clock, cls: 'stc-state--inprogress' },
  futura: { label: 'Disponível', icon: PlayCircle, cls: 'stc-state--available' },
  bloqueada: { label: 'Bloqueada', icon: Lock, cls: 'stc-state--blocked' },
}

const SESSION_STATE_LABEL: Record<string, string> = {
  concluida: 'Concluída',
  em_andamento: 'Em andamento',
  pendente: 'Pendente',
}

/**
 * Dia canônico de cada sessão do contrato de formato (ordem canônica
 * TL1→…→Corrida preservada): Sexta = treinos + qualificações de Sprint;
 * Sábado = Sprint e/ou Q1–Q3; Domingo = Corrida.
 */
const SESSION_DAY_BY_CODE: Record<string, string> = {
  TL1: 'Sexta',
  TL2: 'Sexta',
  TL3: 'Sexta',
  SQ1: 'Sexta',
  SQ2: 'Sexta',
  SQ3: 'Sexta',
  Sprint: 'Sábado',
  Q1: 'Sábado',
  Q2: 'Sábado',
  Q3: 'Sábado',
  Corrida: 'Domingo',
}

const WEATHER_CONDITION_LABEL: Record<string, string> = {
  SECO: 'Seco',
  CHUVA_LEVE: 'Chuva leve',
  CHUVA_FORTE: 'Chuva forte',
  NUBLADO: 'Nublado',
}

export function SeasonOverviewTab({
  season,
  events,
  currentEvent,
  career,
  careerState,
  receipts,
  onOpenWeekend,
  onOpenResult,
  onSimulate,
  onVerCalendario,
  onOpenCircuit,
  onStateRepaired,
}: SeasonOverviewTabProps) {
  // Trilha numerada 01–N com estado derivado das regras existentes.
  const trail = useMemo(
    () => buildCalendarTrail(events, season.current_round),
    [events, season.current_round],
  )

  // Janela de seis etapas: limites corretos vindos do modelo canônico;
  // a primeira janela é a que contém a etapa em disputa.
  const [windowStartRound, setWindowStartRound] = useState(() =>
    getCalendarWindowStart(events.length, season.current_round, null),
  )

  const windowSteps = useMemo(() => {
    const idx = trail.findIndex((t) => t.round === windowStartRound)
    const start = idx >= 0 ? idx : 0
    return trail.slice(start, start + CALENDAR_WINDOW_SIZE)
  }, [trail, windowStartRound])

  const canPrev = windowStartRound > 1
  const canNext = windowStartRound + CALENDAR_WINDOW_SIZE <= events.length

  const shiftWindow = (delta: number) => {
    setWindowStartRound((w) =>
      Math.min(Math.max(1, w + delta * CALENDAR_WINDOW_SIZE), events.length),
    )
  }

  const summary = useMemo(
    () => getCalendarSummary(events, season.current_round, events.length),
    [events, season.current_round],
  )

  /**
   * Programação do fim de semana do painel técnico: contrato do FORMATO REAL
   * da etapa (getWeekendSessions) cruzado com o estado PERSISTIDO
   * (getWeekendSessionTrail). Nada fixo, nada inferido.
   */
  const weekendSessions = useMemo<WeekendSessionDisplayItem[]>(() => {
    if (!currentEvent) return []
    const formato = currentEvent.weekend_format || 'CONVENTIONAL'
    const sessionTrail = getWeekendSessionTrail(currentEvent)
    const stateByCode = new Map(sessionTrail.items.map((item) => [item.code, item.state]))
    return getWeekendSessions(formato).map((s) => {
      const estado = stateByCode.get(s.code) ?? 'pendente'
      return {
        dia: SESSION_DAY_BY_CODE[s.code] ?? 'Domingo',
        sessao: s.name,
        estado,
        estadoLabel: SESSION_STATE_LABEL[estado] ?? estado,
      }
    })
  }, [currentEvent])

  const eventByRound = useMemo(() => {
    const map = new Map<number, SeasonEvent>()
    events.forEach((ev) => map.set(ev.round, ev))
    return map
  }, [events])

  return (
    <div className="stc-overview space-y-6">
      {/* GP ativo/próximo como protagonista (reuso do painel existente, sem
          Ajustes/Detalhes). O painel abre o CircuitDetailDialog do circuito em
          foco a partir da mídia/título — handler único da página. */}
      {currentEvent && (
        <div className="stc-overview-hero">
          <SeasonNextGpPanel
            season={season}
            event={currentEvent}
            totalRounds={events.length}
            onSimulate={onSimulate}
            onOpenCircuit={onOpenCircuit}
          />
        </div>
      )}

      {/* Linha de resumo da temporada */}
      <p className="stc-overview-summary text-xs font-mono text-muted-foreground">
        Temporada {season.year} · {summary.officialized}/{summary.total} etapas oficializadas
        {summary.currentRound
          ? ` · etapa em disputa: E${String(summary.currentRound).padStart(2, '0')}`
          : ''}
        {summary.sprintTotal > 0 ? ` · ${summary.sprintDone}/${summary.sprintTotal} Sprints` : ''}
      </p>

      {/* Composição da prancha: foto+história à esquerda; técnico do GP + histórico
          do GP na carreira à direita. Mobile empilha verticalmente. */}
      {currentEvent && (
        <div className="stc-ov-grid">
          <SeasonCircuitHistoryPanel event={currentEvent} />
          <div className="stc-ov-col-right">
            <SeasonNextGpTechPanel
              event={currentEvent}
              etapaAtual={currentEvent.round}
              etapasTotais={events.length}
              formatoLabel={currentEvent.weekend_format === 'SPRINT' ? 'Sprint' : 'Convencional'}
              isSprint={currentEvent.weekend_format === 'SPRINT'}
              sessions={weekendSessions}
              temperaturaLabel={
                currentEvent.weather?.trackTempC != null
                  ? `Pista ${currentEvent.weather.trackTempC} °C`
                  : null
              }
              chuvaProbLabel={
                // Probabilidade canônica EXCLUSIVA do catálogo do circuito
                // (Circuit.rain_probability) — nunca derivada de condition
                // (SECO/CHUVA_LEVE não viram porcentagem).
                (() => {
                  const circ = circuits.find((c) => c.id === currentEvent.circuit_id)
                  return typeof circ?.rain_probability === 'number'
                    ? `${Math.round(circ.rain_probability)}% de chance de chuva`
                    : null
                })()
              }
              chuvaCondicaoLabel={
                currentEvent.weather?.condition
                  ? (WEATHER_CONDITION_LABEL[currentEvent.weather.condition] ??
                    currentEvent.weather.condition)
                  : null
              }
              onVerCalendario={onVerCalendario}
            />
            <SeasonGpCareerHistoryTable event={currentEvent} allEvents={events} />
          </div>
        </div>
      )}

      {/* Janela de seis etapas */}
      <section className="stc-window" aria-label="Janela de etapas da temporada">
        <header className="stc-window-header">
          <h3 className="stc-window-title">
            <CalendarDays className="w-4 h-4 text-cyan-300" aria-hidden="true" />
            Etapas
          </h3>
          <div className="stc-window-nav">
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={() => shiftWindow(-1)}
              disabled={!canPrev}
              aria-label="Etapas anteriores"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </Button>
            <span className="stc-window-range font-mono text-xs text-muted-foreground">
              {windowSteps.length > 0
                ? `E${String(windowSteps[0].round).padStart(2, '0')}–E${String(
                    windowSteps[windowSteps.length - 1].round,
                  ).padStart(2, '0')}`
                : '—'}
            </span>
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={() => shiftWindow(1)}
              disabled={!canNext}
              aria-label="Próximas etapas"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
        </header>

        <div className="stc-window-grid">
          {windowSteps.map((step) => {
            const meta = TRAIL_STATE_META[step.state]
            const Icon = meta.icon
            const ev = eventByRound.get(step.round)
            const isHighlighted = currentEvent?.round === step.round
            return (
              <button
                type="button"
                key={step.round}
                className={cn('stc-gp-card', meta.cls, isHighlighted && 'stc-gp-card--active')}
                onClick={() => {
                  if (!ev) return
                  if (step.state === 'oficializada') onOpenResult(ev)
                  else if (step.state === 'atual' || step.state === 'futura') onOpenWeekend(ev)
                  else onOpenCircuit(ev)
                }}
                aria-label={`Etapa ${step.round}: ${ev?.track_name ?? `etapa ${step.round}`}. Estado: ${meta.label}`}
              >
                <div className="stc-gp-card-round">
                  <span className="stc-trail-dot" aria-hidden="true" />
                  <span className="font-mono text-xs">E{String(step.round).padStart(2, '0')}</span>
                  {step.isSprint && (
                    <Badge className="stc-badge-sprint font-mono text-[10px] px-2 py-0">
                      SPRINT
                    </Badge>
                  )}
                  {isHighlighted && (
                    <Badge className="stc-badge-focus font-mono text-[10px] px-2 py-0">
                      EM FOCO
                    </Badge>
                  )}
                </div>
                <div className="stc-gp-card-body">
                  <span className="stc-gp-card-name">
                    {ev?.track_name ?? `Etapa ${step.round}`}
                  </span>
                </div>
                <span className="stc-gp-card-state">
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  {meta.label}
                </span>
              </button>
            )
          })}
        </div>
        {windowSteps.length === 0 && (
          <p className="stc-window-empty text-sm text-muted-foreground flex items-center gap-2">
            <Info className="w-4 h-4" aria-hidden="true" />
            Nenhuma etapa nesta janela.
          </p>
        )}
      </section>

      {/* Cota de novatos compacta + recuperação de fim de semana (preservados) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <RookieQuotaCompactCard
          career={career}
          careerState={careerState}
          events={events}
          receipts={receipts}
        />
        <WeekendStateRecoveryPanel career={career} onStateRepaired={onStateRepaired} />
      </div>
    </div>
  )
}
