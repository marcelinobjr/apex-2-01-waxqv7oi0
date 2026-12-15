/**
 * UX-08 — PAINEL DIREITO da Visão geral da Temporada: "PRÓXIMO GP".
 * Identidade, traçado SVG canônico em alto contraste (APEX-CIRCUIT-CONTRAST-01),
 * indicadores técnicos do catálogo (etapa, voltas, extensão, sentido),
 * meteorologia disponível (sem probabilidade inventada) e PROGRAMAÇÃO DO
 * FIM DE SEMANA a partir do formato real da etapa (nada fixo).
 */
import { circuits } from '@/data/game'
import { CountryFlag } from '@/components/career/CountryFlag'
import type { SeasonEventRecord } from '@/services/teamManagement'

export interface WeekendSessionDisplayItem {
  dia: string
  sessao: string
  estado: 'pendente' | 'disponivel' | 'em_andamento' | 'concluida'
  estadoLabel: string
}

interface SeasonNextGpTechPanelProps {
  event: SeasonEventRecord
  etapaAtual: number
  etapasTotais: number
  formatoLabel: string
  isSprint: boolean
  sessions: WeekendSessionDisplayItem[]
  temperaturaLabel: string | null
  chuvaProbLabel: string | null
  chuvaCondicaoLabel: string | null
  onVerCalendario: () => void
}

const ESTADO_CLASS: Record<WeekendSessionDisplayItem['estado'], string> = {
  pendente: 'stc-ov-session--pendente',
  disponivel: 'stc-ov-session--disponivel',
  em_andamento: 'stc-ov-session--em-andamento',
  concluida: 'stc-ov-session--concluida',
}

export function SeasonNextGpTechPanel({
  event,
  etapaAtual,
  etapasTotais,
  formatoLabel,
  isSprint,
  sessions,
  temperaturaLabel,
  chuvaProbLabel,
  chuvaCondicaoLabel,
  onVerCalendario,
}: SeasonNextGpTechPanelProps) {
  const circ = circuits.find((c) => c.id === event.circuit_id)
  const trace = circ?.svgPath || circ?.imagem

  const indicadores: Array<{ termo: string; valor: string }> = [
    { termo: 'Etapa', valor: `${etapaAtual} de ${etapasTotais}` },
    { termo: 'Voltas', valor: circ ? String(circ.voltas) : '—' },
    { termo: 'Extensão', valor: circ ? `${circ.extensaoKm.toFixed(3)} km` : '—' },
    {
      termo: 'Sentido',
      valor: circ
        ? circ.sentidoCorrida === 'horario'
          ? 'Horário'
          : circ.sentidoCorrida === 'anti-horario'
            ? 'Anti-horário'
            : 'Misto'
        : '—',
    },
  ]

  return (
    <section className="stc-ov-panel stc-ov-gp" aria-labelledby="stc-ov-gp-title">
      <header className="stc-ov-panel-head">
        <div>
          <h2 id="stc-ov-gp-title" className="stc-ov-panel-title">
            {event.track_name}
          </h2>
          <span className="stc-ov-panel-sub">
            {circ ? circ.nome : 'Circuito do calendário'}
            {circ ? ` · ${circ.pais}` : ''}
          </span>
        </div>
        <div className="stc-ov-gp-flag-row">
          {circ && <CountryFlag codigo={circ.codigoPais} className="stc-ov-gp-flag" />}
          <span className="stc-ov-format-tag" data-sprint={isSprint ? 'true' : 'false'}>
            {formatoLabel}
          </span>
        </div>
      </header>

      <div className="stc-ov-gp-body">
        <div className="stc-ov-gp-tracebox" aria-hidden="true">
          {trace && (
            <img
              src={trace}
              alt=""
              width={360}
              height={260}
              loading="lazy"
              className="stc-ov-trace-img"
            />
          )}
        </div>

        <dl className="stc-ov-tech">
          {indicadores.map((ind) => (
            <div key={ind.termo} className="stc-ov-tech-item">
              <dt>{ind.termo}</dt>
              <dd>{ind.valor}</dd>
            </div>
          ))}
          <div className="stc-ov-tech-item">
            <dt>Temperatura</dt>
            <dd>{temperaturaLabel ?? 'Indisponível'}</dd>
          </div>
          <div className="stc-ov-tech-item">
            <dt>Chuva</dt>
            <dd>{chuvaProbLabel ?? chuvaCondicaoLabel ?? 'Indisponível'}</dd>
          </div>
        </dl>
      </div>

      <div className="stc-ov-weekend">
        <h3 className="stc-ov-weekend-title">Formato do fim de semana</h3>
        <ul className="stc-ov-sessions" aria-label="Programação do fim de semana">
          {sessions.map((s, i) => (
            <li
              key={`${s.dia}-${s.sessao}-${i}`}
              className={`stc-ov-session ${ESTADO_CLASS[s.estado]}`}
              data-state={s.estado}
            >
              <span className="stc-ov-session-dia">{s.dia}</span>
              <span className="stc-ov-session-nome">{s.sessao}</span>
              <span className="stc-ov-session-estado">{s.estadoLabel}</span>
            </li>
          ))}
        </ul>
        <button type="button" className="stc-ov-link-btn" onClick={onVerCalendario}>
          Ver calendário completo
        </button>
      </div>
    </section>
  )
}
