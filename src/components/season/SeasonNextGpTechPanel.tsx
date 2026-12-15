import { CalendarDays } from 'lucide-react'
import { CountryFlag } from '@/components/career/CountryFlag'
import { Button } from '@/components/ui/button'
import type { Circuit } from '@/data/game'
import type { SeasonEventRecord } from '@/services/teamManagement'

interface SeasonNextGpTechPanelProps {
  event: SeasonEventRecord
  circuit?: Circuit | null
  sessions: Array<{ code: string; name: string; sessionType: string; day: string; state: string }>
  onOpenCircuit?: () => void
}

/**
 * UX-08 — painel técnico do próximo GP (coluna direita da Visão Geral):
 * traçado + ficha técnica + meteorologia (rain_probability do catálogo — nunca
 * derivada de condition SECO/CHUVA) + programação do fim de semana em 3 colunas.
 *
 * Sem botão interno "Ver calendário completo": a ação única de navegação vive
 * na base da página (SeasonPage), nunca duplicada dentro do painel.
 */
export function SeasonNextGpTechPanel({
  event,
  circuit,
  sessions,
  onOpenCircuit,
}: SeasonNextGpTechPanelProps) {
  return (
    <section className="stc-ov-panel" aria-labelledby="stc-ov-gp-title">
      <header className="stc-ov-panel-head">
        <h2 id="stc-ov-gp-title" className="stc-ov-panel-title">
          Próximo Grande Prêmio
        </h2>
        <span
          className="stc-ov-format-tag"
          data-sprint={event.weekend_format === 'SPRINT' ? 'true' : 'false'}
        >
          {event.weekend_format === 'SPRINT' ? 'Formato Sprint' : 'Formato Convencional'}
        </span>
      </header>

      <div className="stc-ov-gp-body">
        <div className="stc-ov-gp-tracebox">
          {circuit ? (
            <button
              type="button"
              className="stc-ov-trace-btn"
              onClick={onOpenCircuit}
              aria-label={`Ver detalhes do circuito ${circuit.nome}`}
            >
              <img
                src={circuit.svgPath || circuit.imagem}
                alt={`Traçado do circuito ${circuit.nome}`}
                className="stc-ov-trace-img"
                width={260}
                height={180}
                loading="lazy"
              />
            </button>
          ) : (
            <span className="stc-ov-photo-fallback-txt">Traçado não disponível</span>
          )}
        </div>
        <dl className="stc-ov-tech">
          <div className="stc-ov-tech-item">
            <dt>Etapa</dt>
            <dd>
              {event.round}
              {event.weekend_format === 'SPRINT' ? ' · Sprint' : ''}
            </dd>
          </div>
          <div className="stc-ov-tech-item">
            <dt>Circuito</dt>
            <dd>{circuit?.nome ?? event.track_name}</dd>
          </div>
          <div className="stc-ov-tech-item">
            <dt>País</dt>
            <dd className="stc-ov-gp-flag-row">
              <span className="stc-ov-gp-flag">
                <CountryFlag code={event.country_code} />
              </span>
              {circuit?.pais ?? event.country_name}
            </dd>
          </div>
          <div className="stc-ov-tech-item">
            <dt>Extensão</dt>
            <dd>{circuit ? `${circuit.extensaoKm.toFixed(3)} km` : '—'}</dd>
          </div>
          <div className="stc-ov-tech-item">
            <dt>Voltas</dt>
            <dd>{circuit?.voltas ?? '—'}</dd>
          </div>
          <div className="stc-ov-tech-item">
            <dt>Chuva (catálogo)</dt>
            <dd>
              {typeof circuit?.rain_probability === 'number' ? `${circuit.rain_probability}%` : '—'}
            </dd>
          </div>
        </dl>
      </div>

      <div className="stc-ov-weekend">
        <h3 className="stc-ov-weekend-title">Programação do fim de semana</h3>
        <div className="stc-ov-sessions" role="list">
          {sessions.map((s) => (
            <div
              key={s.code}
              role="listitem"
              className={`stc-ov-session stc-ov-session--${s.state}`}
            >
              <span className="stc-ov-session-dia">{s.day}</span>
              <span className="stc-ov-session-nome">{s.name}</span>
              <span className="stc-ov-session-estado">{estadoLabel(s.state)}</span>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-1.5 text-[10px] font-mono text-muted-foreground">
          <CalendarDays className="w-3 h-3" aria-hidden="true" />
          <span>Sexta · Sábado · Domingo</span>
        </div>
      </div>
    </section>
  )
}

function estadoLabel(state: string): string {
  switch (state) {
    case 'concluida':
      return 'Concluída'
    case 'em_andamento':
      return 'Em andamento'
    case 'disponivel':
      return 'Disponível'
    default:
      return 'Pendente'
  }
}
