/**
 * UX-08A — hero do GP ativo/próximo, protagonista da Visão geral.
 *
 * Composição da prancha aprovada: banner de largura total com a fotografia do
 * circuito como fundo dominante (aqui, o SVG canônico do traçado — não existe
 * foto fotográfica de circuito no repositório de assets) com gradiente escuro
 * à esquerda preservando a leitura; selo de estado (PRÓXIMO GP / EM ANDAMENTO
 * / AGUARDANDO / CONCLUÍDA); bandeira + nome do GP em tipografia grande;
 * circuito + etapa abaixo; trilha de sessões TL1 → … → CORRIDA com estado
 * REAL do persistido (stagesHistory, via getWeekendSessionTrail — nunca
 * inferido pela existência de sessão posterior); CTA principal ciano.
 *
 * Apresentação exclusiva: nenhum caminho novo para iniciar, avançar ou
 * oficializar. APEX-CIRCUIT-CONTRAST-01: os SVGs canônicos não são alterados.
 */
import { ChevronRight, FastForward, Settings2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { circuits } from '@/data/game'
import { assets } from '@/lib/assets'
import { CountryFlag } from '@/components/career/CountryFlag'
import { getWeekendSessionTrail } from './seasonCalendarModel'
import type { SeasonEventRecord, SeasonRecord } from '@/services/teamManagement'

interface SeasonNextGpPanelProps {
  season: SeasonRecord
  event: SeasonEventRecord
  totalRounds: number
  onSimulate: (ev: SeasonEventRecord) => void
  onAdjust: () => void
  /** Ação explícita de detalhes do circuito (painel lateral). */
  onOpenCircuit: (ev: SeasonEventRecord) => void
}

const SESSION_STATE_LABEL: Record<string, string> = {
  concluida: 'Concluída',
  em_andamento: 'Em andamento',
  pendente: 'Pendente',
}

export function SeasonNextGpPanel({
  season,
  event,
  totalRounds,
  onSimulate,
  onAdjust,
  onOpenCircuit,
}: SeasonNextGpPanelProps) {
  const navigate = useNavigate()
  const circ = circuits.find((c) => c.id === event.circuit_id)
  const isCurrent = event.round === season.current_round
  const isSprint = event.weekend_format === 'SPRINT'
  const isCompleted = event.status === 'COMPLETED'
  const aguardando = !isCurrent && !isCompleted
  const imagem = circ?.svgPath || circ?.imagem || assets.circuit(1)

  // Estado das sessões: EXCLUSIVAMENTE do persistido; GP não iniciado = tudo pendente.
  const sessionTrail = !isCompleted ? getWeekendSessionTrail(event) : null
  const isPartial = weekendSimulationIsPartial(season, event)

  const selo = isCompleted
    ? 'ETAPA CONCLUÍDA'
    : aguardando
      ? 'AGUARDANDO ETAPA ANTERIOR'
      : sessionTrail?.started
        ? 'EM ANDAMENTO'
        : 'PRÓXIMO GP'

  const ctaLabel = sessionTrail?.started ? 'Continuar fim de semana' : 'Entrar no GP'

  return (
    <section
      aria-labelledby="season-next-gp-title"
      className="stc-hero"
      data-state={isCompleted ? 'concluida' : aguardando ? 'aguardando' : 'ativo'}
    >
      {/* Fundo dominante: traçado canônico ampliado + gradiente escuro à esquerda.
          A mídia é botão: clicar na foto abre o painel do circuito clicado. */}
      <button
        type="button"
        className="stc-hero-media"
        onClick={() => onOpenCircuit(event)}
        aria-label={`Abrir detalhes do circuito ${circ?.nome || event.track_name}`}
      >
        <img
          src={imagem}
          alt=""
          width={1400}
          height={560}
          loading="lazy"
          className="stc-hero-media-img"
        />
        <span className="stc-hero-shade" aria-hidden="true" />
      </button>

      <div className="stc-hero-body">
        <div className="stc-hero-meta">
          <span className="stc-hero-seal">{selo}</span>
          <span className="stc-hero-format">
            {isSprint ? 'Formato Sprint' : 'Formato convencional'}
          </span>
          {event.weather ? (
            <span className="stc-hero-weather">
              {event.weather.condition} · pista {event.weather.trackTempC} °C
            </span>
          ) : null}
        </div>

        <h2 id="season-next-gp-title" className="stc-hero-title">
          <button
            type="button"
            className="stc-hero-title-btn"
            onClick={() => onOpenCircuit(event)}
            aria-label={`Abrir detalhes do circuito ${circ?.nome || event.track_name}`}
          >
            <CountryFlag codigo={circ?.codigoPais || event.country_code} width={30} />
            <span>{event.track_name}</span>
          </button>
        </h2>

        <p className="stc-hero-sub">
          {circ?.nome || event.track_name} · Etapa {event.round} de {totalRounds}
        </p>

        {sessionTrail && sessionTrail.items.length > 0 && (
          <ol className="stc-hero-trail" aria-label="Progresso das sessões do fim de semana">
            {sessionTrail.items.map((s) => (
              <li key={s.code} className="stc-hero-trail-step" data-state={s.state}>
                <span className="stc-hero-trail-dot" aria-hidden="true">
                  {s.state === 'concluida' ? '✓' : ''}
                </span>
                <span className="stc-hero-trail-code">{s.code}</span>
                <span className="sr-only">{SESSION_STATE_LABEL[s.state] ?? s.state}</span>
              </li>
            ))}
          </ol>
        )}

        {isCompleted ? null : aguardando ? (
          <p className="stc-hero-note">Aguardando a etapa {event.round - 1} ser oficializada.</p>
        ) : (
          <div className="stc-hero-actions">
            <Button
              size="lg"
              className="stc-hero-cta font-bold"
              onClick={() => navigate(`/temporada/fim-de-semana/${event.id}`)}
            >
              {ctaLabel}
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onSimulate(event)}
              className="stc-hero-secondary font-bold"
              title={
                isPartial
                  ? 'Simular as sessões restantes e avançar rodada'
                  : 'Simular todas as sessões e avançar rodada'
              }
            >
              <FastForward className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
              {isPartial ? 'Simular restante' : 'Simular'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={onAdjust}
              className="stc-hero-secondary font-medium"
            >
              <Settings2 className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> Ajustes
            </Button>
          </div>
        )}
      </div>

      <div className="stc-hero-side">
        <button type="button" className="stc-circuit-link" onClick={() => onOpenCircuit(event)}>
          Detalhes do circuito
        </button>
      </div>
    </section>
  )
}

/** Envoltório simples para manter a importação do serviço única no arquivo. */
import { weekendSimulationService } from '@/services/weekendSimulationService'
function weekendSimulationIsPartial(season: SeasonRecord, event: SeasonEventRecord): boolean {
  try {
    return weekendSimulationService.canSimulateEvent(season, event).isPartial
  } catch {
    return false
  }
}
