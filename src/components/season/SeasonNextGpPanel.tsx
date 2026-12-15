import { FastForward, Play, Settings2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { circuits } from '@/data/game'
import { assets } from '@/lib/assets'
import { getWeekendSessions } from '@/services/calendarService'
import { weekendSimulationService } from '@/services/weekendSimulationService'
import type { SeasonEventRecord, SeasonRecord } from '@/services/teamManagement'

interface SeasonNextGpPanelProps {
  season: SeasonRecord
  event: SeasonEventRecord
  totalRounds: number
  onSimulate: (ev: SeasonEventRecord) => void
  onAdjust: () => void
}

/**
 * UX-08A item 3 — painel de destaque do próximo Grande Prêmio, protagonista da
 * página (logo abaixo das abas). Mantém nome, país, circuito, voltas,
 * comprimento, formato, condições disponíveis, estado do fim de semana e as
 * ações existentes (rota do fim de semana, simulação e modal de GP); nenhum
 * caminho novo para iniciar, avançar ou oficializar.
 *
 * APEX-CIRCUIT-CONTRAST-01: o traçado é apresentado sobre painel azul-petróleo
 * com moldura ciano (tratamento só na camada de apresentação); os SVGs
 * canônicos não são alterados.
 */
export function SeasonNextGpPanel({
  season,
  event,
  totalRounds,
  onSimulate,
  onAdjust,
}: SeasonNextGpPanelProps) {
  const navigate = useNavigate()
  const circ = circuits.find((c) => c.id === event.circuit_id)
  const isCurrent = event.round === season.current_round
  const isSprint = event.weekend_format === 'SPRINT'
  const imagem = circ?.svgPath || circ?.imagem || assets.circuit(1)
  const sessoes = (
    event.sessions_planned && event.sessions_planned.length > 0
      ? event.sessions_planned
      : getWeekendSessions(event.weekend_format || 'CONVENTIONAL')
  )
    .map((s) => s.code)
    .join(' · ')

  return (
    <section
      aria-labelledby="season-next-gp-title"
      className="stc-gp-panel rounded-2xl border border-primary/40 bg-card/60 p-4 md:p-6 grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] items-center"
    >
      <div className="space-y-3 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="font-mono text-[10px] font-bold">
            {isCurrent ? 'PRÓXIMO GP' : 'AGUARDANDO ETAPA ANTERIOR'}
          </Badge>
          <Badge
            variant="outline"
            className="font-mono text-[10px] text-muted-foreground border-border/40"
          >
            {isSprint ? 'SPRINT' : 'CONVENCIONAL'}
          </Badge>
        </div>
        <div>
          <p className="text-xs font-mono text-muted-foreground">
            Etapa {event.round} de {totalRounds}
            {circ?.pais || event.country_code ? ` · ${circ?.pais || event.country_code}` : ''}
          </p>
          <h2 id="season-next-gp-title" className="text-2xl font-extrabold tracking-tight">
            {event.track_name}
          </h2>
          <p className="text-sm text-muted-foreground">
            Circuito de {circ?.nome || event.track_name} · {circ?.voltas ?? '—'} voltas ·{' '}
            {circ?.extensaoKm ?? '—'} km
          </p>
        </div>
        <p className="text-xs font-mono text-muted-foreground">
          <span className="font-bold text-foreground">Sessões:</span> {sessoes}
        </p>
        <p className="text-xs font-mono text-muted-foreground">
          {event.weather
            ? `${event.weather.condition} · pista ${event.weather.trackTempC} °C`
            : 'Condições ainda não definidas'}
        </p>

        {isCurrent ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              size="sm"
              onClick={() => navigate(`/temporada/fim-de-semana/${event.id}`)}
              className="font-bold bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              <Play className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Entrar no GP
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onSimulate(event)}
              className="font-bold border-amber-500/50 text-amber-400 hover:bg-amber-500/10"
              title={
                weekendSimulationService.canSimulateEvent(season, event).isPartial
                  ? 'Simular as sessões restantes e avançar rodada'
                  : 'Simular todas as sessões e avançar rodada'
              }
            >
              <FastForward className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
              {weekendSimulationService.canSimulateEvent(season, event).isPartial
                ? 'Simular restante'
                : 'Simular'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={onAdjust}
              className="font-medium border-slate-700 text-slate-300"
            >
              <Settings2 className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Ajustes
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground pt-1">
            Aguardando a etapa {event.round - 1} ser oficializada.
          </p>
        )}
      </div>

      <div className="stc-gp-trace rounded-xl border border-cyan-400/30 bg-background/60 p-3 flex items-center justify-center min-h-[180px]">
        <img
          src={imagem}
          alt=""
          width={480}
          height={320}
          className="max-h-[260px] w-full object-contain stc-gp-trace-img"
          onError={(e) => {
            e.currentTarget.src = assets.branding.cover
          }}
        />
      </div>
    </section>
  )
}
