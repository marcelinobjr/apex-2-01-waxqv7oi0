/**
 * UX-08 — ABA CALENDÁRIO CONSOLIDADA: UMA única grade de cartões completos.
 *
 * A duplicidade anterior (esta grade simples + a grade completa inline da
 * SeasonPage) foi eliminada: a SeasonPage agora renderiza SOMENTE este
 * componente, com os cartões completos.
 *
 * Estrutura da aba: indicadores resumidos → trilha numerada 01–N → janela de
 * SEIS cartões completos → controles Anterior/Próximo. A trilha abre o grupo
 * que contém a etapa selecionada e a destaca (ciano), sem iniciar o GP.
 *
 * Cada cartão apresenta: número da etapa, circuito, país (bandeira), traçado
 * (SVG canônico; filtro branco APENAS na camada de apresentação —
 * APEX-CIRCUIT-CONTRAST-01), voltas, extensão, formato Sprint/convencional,
 * sessões previstas (contrato real do formato), estado da etapa, meteorologia
 * e ações (Simular / Iniciar / Ajustes / Ver Resultado — handlers originais
 * recebidos da SeasonPage).
 *
 * Estados: Oficializada / Em andamento / Disponível / Bloqueada. Uma etapa
 * disponível e NÃO iniciada nunca aparece como "Em disputa". O estado vem do
 * registro persistido (status + weekendProgress); nenhuma regra de progressão
 * do Race Engine é alterada.
 *
 * Botão "Detalhes" (v0.0.637): em TODOS os cartões, ao lado das ações
 * esportivas — abre o CircuitPhotoHistoryDialog com foto + história do
 * circuito DO CARTÃO. A consulta funciona mesmo em etapa bloqueada: o
 * bloqueio esportivo não impede consulta ao catálogo.
 *
 * Meteorologia: enquanto o fim de semana não começou, só o risco de chuva
 * canônico do catálogo (circuit.rain_probability) é divulgado; condição e
 * temperaturas definitivas só com estado persistido no evento. CHUVA nunca é
 * derivada de SECO/CHUVA_LEVE.
 */
import { ChevronLeft, ChevronRight, Flag, Trophy } from 'lucide-react'
import { useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CountryFlag } from '@/components/career/CountryFlag'
import { CircuitPhotoHistoryDialog } from '@/components/season/CircuitPhotoHistoryDialog'
import { cn } from '@/lib/utils'
import { drivers } from '@/data/game'
import type { Circuit } from '@/data/game'
import type { SeasonEventRecord, SeasonRecord } from '@/services/teamManagement'
import { weekendSimulationService } from '@/services/weekendSimulationService'
import {
  buildCalendarTrail,
  CALENDAR_WINDOW_SIZE,
  getCalendarSummary,
  getCalendarWindowStart,
  getTrailState,
  getWeekendSessionTrail,
  type TrailState,
} from '@/components/season/seasonCalendarModel'
import { getWeekendSessions } from '@/services/calendarService'

interface SeasonCalendarOverviewProps {
  season: SeasonRecord
  events: SeasonEventRecord[]
  circuits: Circuit[]
  onSimulate: (ev: SeasonEventRecord) => void
  onAdjust: () => void
  onOpenWeekend: (ev: SeasonEventRecord) => void
  onOpenResult: (ev: SeasonEventRecord) => void
}

/** Rótulos da trilha — "atual" é a PRÓXIMA a disputar, nunca "Em disputa". */
const TRAIL_LABEL: Record<TrailState, string> = {
  oficializada: 'Oficializada',
  atual: 'Próxima a disputar',
  bloqueada: 'Bloqueada',
  futura: 'Disponível',
}

const TRAIL_CLASS: Record<TrailState, string> = {
  oficializada: 'stc-trail-dot--done',
  atual: 'stc-trail-dot--current',
  bloqueada: 'stc-trail-dot--locked',
  futura: 'stc-trail-dot--future',
}

/** Estado do CARTÃO — distingue disponível não iniciada de em andamento. */
type CardState = 'oficializada' | 'em_andamento' | 'disponivel' | 'bloqueada'

function getCardState(
  ev: SeasonEventRecord,
  currentRound: number,
  weekendStarted: boolean,
): CardState {
  if (ev.status === 'COMPLETED') return 'oficializada'
  if (ev.round === currentRound) return weekendStarted ? 'em_andamento' : 'disponivel'
  if (ev.round > currentRound) return 'bloqueada'
  return 'disponivel'
}

const CARD_STATE_LABEL: Record<CardState, string> = {
  oficializada: 'Oficializada',
  em_andamento: 'Em andamento',
  disponivel: 'Disponível',
  bloqueada: 'Bloqueada',
}

const CARD_STATE_BADGE: Record<CardState, string> = {
  oficializada: 'border-emerald-500/40 text-emerald-400',
  em_andamento: 'border-cyan-400/60 text-cyan-300',
  disponivel: 'border-cyan-400/40 text-cyan-200/90',
  bloqueada: 'border-border/40 text-muted-foreground',
}

/** Rótulos da condição persistida no evento (estado REAL, sem derivação). */
const CONDITION_LABELS: Record<string, string> = {
  SECO: 'Seco',
  CHUVA_LEVE: 'Chuva leve',
  CHUVA_FORTE: 'Chuva forte',
  NUBLADO: 'Nublado',
}

const SESSION_CHIP_BY_TYPE: Record<string, string> = {
  SPRINT: 'bg-purple-600/30 text-purple-300 border border-purple-500/50',
  RACE: 'bg-red-600/30 text-red-300 border border-red-500/50',
  QUALIFYING: 'bg-amber-500/20 text-amber-300 border border-amber-500/30',
}

export function SeasonCalendarOverview({
  season,
  events,
  circuits,
  onSimulate,
  onAdjust,
  onOpenWeekend,
  onOpenResult,
}: SeasonCalendarOverviewProps) {
  const currentRound = season.current_round
  const trail = buildCalendarTrail(events, currentRound)
  const summary = getCalendarSummary(events, currentRound, season.total_rounds || events.length)
  const [windowStart, setWindowStart] = useState(() =>
    getCalendarWindowStart(trail.length, summary.currentRound, null),
  )
  const [selectedRound, setSelectedRound] = useState<number | null>(summary.currentRound)

  // UX-08 (v0.0.637) — Detalhes: circuito do CARTÃO clicado, nunca a etapa
  // atual da carreira. O acionador é devolvido ao foco no fechamento.
  const [detailCircuit, setDetailCircuit] = useState<Circuit | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const detailTriggerRef = useRef<HTMLButtonElement | null>(null)

  const openCircuitDetails = (circ: Circuit, trigger: HTMLButtonElement | null) => {
    detailTriggerRef.current = trigger
    setDetailCircuit(circ)
    setDetailOpen(true)
  }

  const windowEvents = events
    .filter((ev) => ev.round >= windowStart && ev.round < windowStart + CALENDAR_WINDOW_SIZE)
    .sort((a, b) => a.round - b.round)

  // Navegação só entre grupos existentes (janelas de seis a partir da 01).
  const canPrev = windowStart > 1
  const canNext = windowStart + CALENDAR_WINDOW_SIZE <= trail.length
  const windowLabel = `${String(windowStart).padStart(2, '0')}–${String(
    Math.min(windowStart + CALENDAR_WINDOW_SIZE - 1, trail.length),
  ).padStart(2, '0')}`

  const selectRound = (round: number) => {
    setSelectedRound(round)
    setWindowStart(getCalendarWindowStart(trail.length, summary.currentRound, round))
  }

  return (
    <section aria-labelledby="season-calendar-title" className="stc-calendar space-y-4">
      {/* Indicadores resumidos */}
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

      {/* Trilha numerada 01–N — seleciona e destaca, sem iniciar o GP */}
      <ol
        className="stc-trail flex flex-wrap items-center gap-1"
        aria-label="Trilha das etapas da temporada"
      >
        {trail.map((item) => {
          const isSel = selectedRound === item.round
          return (
            <li key={item.round}>
              <button
                type="button"
                onClick={() => selectRound(item.round)}
                title={`Etapa ${item.round} — ${TRAIL_LABEL[item.state]}${
                  item.isSprint ? ' · Sprint' : ''
                }`}
                aria-current={isSel ? 'true' : undefined}
                aria-label={`Etapa ${item.round} — ${TRAIL_LABEL[item.state]}${
                  item.isSprint ? ' · Sprint' : ''
                }`}
                className={cn(
                  'stc-trail-dot',
                  TRAIL_CLASS[item.state],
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

      {/* Grade ÚNICA — seis cartões completos por página */}
      <div className="stc-calendar-grid grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {windowEvents.map((ev) => {
          const circ = circuits.find((c) => c.id === ev.circuit_id)
          const st = getTrailState(ev, currentRound)
          const wtrail = getWeekendSessionTrail(ev)
          const cardSt = getCardState(ev, currentRound, wtrail.started)
          const isSel = selectedRound === ev.round
          const locked = cardSt === 'bloqueada'
          const actionable = cardSt === 'disponivel' || cardSt === 'em_andamento'
          const stateByCode = new Map(wtrail.items.map((i) => [i.code, i.state]))
          const planned =
            ev.sessions_planned && ev.sessions_planned.length > 0
              ? ev.sessions_planned
              : getWeekendSessions(ev.weekend_format || 'CONVENTIONAL')
          const rainPct = circ?.rain_probability
          const traceSrc = circ?.svgPath || circ?.imagem
          const winnerNome =
            cardSt === 'oficializada'
              ? (drivers.find((d) => d.id === ev.results?.raceWinnerDriverId)?.nome ??
                'Piloto Vencedor')
              : null
          const simLabel = weekendSimulationService.canSimulateEvent(season, ev).isPartial
            ? 'Simular restante'
            : 'Simular'

          return (
            <article
              key={ev.id}
              id={`etapa-${ev.round}`}
              aria-label={`Etapa ${ev.round} — ${ev.track_name} — ${CARD_STATE_LABEL[cardSt]}`}
              className={cn(
                'stc-cal2-card rounded-xl border p-4 flex flex-col gap-3',
                cardSt === 'oficializada' && 'stc-cal2-card--done',
                cardSt === 'em_andamento' && 'stc-cal2-card--running',
                locked && 'stc-cal2-card--locked',
                isSel && 'stc-cal2-card--selected',
              )}
            >
              <header className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="stc-cal2-round">
                    ETAPA {String(ev.round).padStart(2, '0')}
                    {ev.weekend_format === 'SPRINT' && (
                      <span className="stc-badge-sprint">SPRINT</span>
                    )}
                  </p>
                  <h3 className="stc-cal2-name">{ev.track_name}</h3>
                  <p className="stc-cal2-country">
                    <CountryFlag
                      codigo={circ?.codigoPais || ev.country_code}
                      width={16}
                      className="stc-cal2-flag"
                    />
                    <span>{circ?.pais || ev.country_code}</span>
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={cn('text-[10px] shrink-0 font-mono', CARD_STATE_BADGE[cardSt])}
                >
                  {CARD_STATE_LABEL[cardSt]}
                </Badge>
              </header>

              {/* Traçado (SVG canônico, contraste branco na apresentação) + ficha técnica */}
              {traceSrc && (
                <div className="stc-cal2-techrow">
                  <div className="stc-cal2-trace-box">
                    <img
                      src={traceSrc}
                      alt={`Traçado do circuito ${circ?.nome || ev.track_name}`}
                      width={132}
                      height={84}
                      loading="lazy"
                      className="stc-cal2-trace-img"
                    />
                  </div>
                  <dl className="stc-cal2-facts">
                    {typeof circ?.voltas === 'number' && (
                      <div className="stc-cal2-fact">
                        <dt>Voltas</dt>
                        <dd>{circ.voltas}</dd>
                      </div>
                    )}
                    {typeof circ?.extensaoKm === 'number' && (
                      <div className="stc-cal2-fact">
                        <dt>Extensão</dt>
                        <dd>{circ.extensaoKm.toFixed(3)} km</dd>
                      </div>
                    )}
                    {ev.weekend_format === 'SPRINT' && (
                      <div className="stc-cal2-fact">
                        <dt>Formato</dt>
                        <dd className="text-amber-300">Sprint</dd>
                      </div>
                    )}
                  </dl>
                </div>
              )}

              {/* Sessões previstas (contrato do formato) + progresso persistido */}
              <div>
                <p className="stc-cal2-sessions-title">Sessões previstas · {planned.length}</p>
                <ul
                  className="stc-session-trail flex flex-wrap gap-1"
                  aria-label="Sessões do fim de semana"
                >
                  {planned.map((s, sIdx) => {
                    const sState = stateByCode.get(s.code)
                    return (
                      <li
                        key={`${s.code}-${sIdx}`}
                        title={s.name}
                        className={cn(
                          'stc-session-chip',
                          SESSION_CHIP_BY_TYPE[s.sessionType] ?? 'bg-neutral-800 text-neutral-300',
                          sState === 'concluida' && 'stc-session-chip--done',
                          sState === 'em_andamento' && 'stc-session-chip--running',
                        )}
                      >
                        {s.code}
                      </li>
                    )
                  })}
                </ul>
              </div>

              {/* Meteorologia: risco de chuva canônico do catálogo; valores
                  definitivos apenas com estado persistido no evento */}
              <div className="stc-cal2-weather">
                <span>
                  {typeof rainPct === 'number' ? (
                    <>
                      Risco de chuva: <strong>{rainPct}%</strong>
                    </>
                  ) : (
                    'Risco de chuva: indisponível'
                  )}
                </span>
                {ev.weather && (wtrail.started || cardSt === 'oficializada') ? (
                  <span className="stc-cal2-weather-cond">
                    {CONDITION_LABELS[ev.weather.condition] ?? ev.weather.condition} · Pista{' '}
                    {ev.weather.trackTempC}°C · Ar {ev.weather.airTempC}°C
                  </span>
                ) : (
                  <span className="stc-cal2-weather-note">
                    Condições definitivas na abertura do fim de semana
                  </span>
                )}
              </div>

              {/* Resultado oficial da etapa oficializada */}
              {cardSt === 'oficializada' && (
                <div className="stc-cal2-winner">
                  <span>
                    Vencedor: <strong>{winnerNome}</strong>
                  </span>
                  {ev.results?.fastestLapDetails && (
                    <span className="stc-cal2-fl">
                      Volta mais rápida: {ev.results.fastestLapDetails.driverName} (
                      {ev.results.fastestLapDetails.timeS.toFixed(3)}s)
                    </span>
                  )}
                </div>
              )}

              {cardSt === 'em_andamento' && (
                <p className="stc-cal2-note">Fim de semana em andamento — retome pelo Iniciar.</p>
              )}

              {/* Ações — handlers originais recebidos da SeasonPage.
                  "Detalhes" (v0.0.637) coexiste com TODAS: consulta de foto +
                  história do circuito do cartão, mesmo em etapa bloqueada. */}
              <div className="stc-cal2-actions stc-cal2-actions--with-details mt-auto">
                {actionable && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs font-bold border-amber-500/50 text-amber-400 hover:bg-amber-500/10"
                      onClick={() => onSimulate(ev)}
                    >
                      {simLabel}
                    </Button>
                    <Button
                      size="sm"
                      className="h-7 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white"
                      onClick={() => onOpenWeekend(ev)}
                    >
                      Iniciar
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs font-medium border-slate-700 text-slate-400"
                      onClick={onAdjust}
                      title="Configurações rápidas de engenharia"
                    >
                      Ajustes
                    </Button>
                  </>
                )}
                {cardSt === 'oficializada' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenResult(ev)}
                    className="w-full h-7 text-xs font-bold border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10"
                  >
                    <Trophy className="w-3 h-3 mr-1" /> Ver Resultado Oficial
                  </Button>
                )}
                {locked && (
                  <span className="stc-cal2-locked-note">
                    Aguardando oficialização da etapa anterior
                  </span>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className="stc-cal2-details-btn h-7 text-xs font-medium"
                  onClick={(e) => openCircuitDetails(circ as Circuit, e.currentTarget)}
                  disabled={!circ}
                  aria-label={`Detalhes do circuito ${circ?.nome || ev.track_name}`}
                  title="Foto e história do circuito"
                >
                  Detalhes
                </Button>
              </div>
            </article>
          )
        })}
      </div>

      {/* UX-08 (v0.0.637) — Box Detalhes do circuito: consulta simples, sem
          efeito na carreira. Conteúdo resolvido pelo circuito do cartão. */}
      <CircuitPhotoHistoryDialog
        open={detailOpen}
        onOpenChange={(o) => {
          setDetailOpen(o)
          if (!o) {
            // Devolve o foco ao botão "Detalhes" que abriu o box.
            window.setTimeout(() => detailTriggerRef.current?.focus(), 0)
          }
        }}
        circuit={detailCircuit}
      />

      {/* Controles Anterior / Próximo — só grupos existentes */}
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
            onClick={() => setWindowStart(windowStart + CALENDAR_WINDOW_SIZE)}
            aria-label="Próximo conjunto de etapas"
          >
            <span className="hidden sm:inline">Próximo</span>
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </section>
  )
}
