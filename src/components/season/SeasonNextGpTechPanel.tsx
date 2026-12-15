/**
 * UX-08 — PAINEL TÉCNICO do próximo GP (coluna direita da Visão geral).
 *
 * Apresentação exclusiva sobre o contrato REAL do evento:
 *  - Cabeçalho com hierarquia ÚNICA (item B): nome do GP → circuito · país,
 *    com bandeira — sem repetição "NomeNome · País";
 *  - Programação do fim de semana em TRÊS COLUNAS (item C): Sexta / Sábado /
 *    Domingo, recebida pronta de SeasonOverviewTab (weekendColumns), derivada
 *    do contrato real do formato (sessions_planned/getWeekendSessions) e dos
 *    estados persistidos (getWeekendSessionTrail) — o TL3 canônico cai no
 *    Sábado; a sequência efetiva da Sprint continua vinda do Race Engine,
 *    que NÃO é modificado;
 *  - SEM botão "Ver calendário" (item D): as ações da Visão geral ficam uma
 *    única vez na região inferior, em SeasonOverviewTab.
 *
 * Nada aqui toca motor esportivo, resultados ou persistência.
 */
import { CloudRain, MapPin, Timer } from 'lucide-react'
import { CountryFlag } from '@/components/career/CountryFlag'
import type { Circuit } from '@/data/game'
import type { SeasonEventRecord } from '@/services/teamManagement'

export interface TechSessionDisplayItem {
  code: string
  name: string
  sessionType: string
  day: string
  state: string
}

export interface TechWeekendColumn {
  day: string
  sessions: TechSessionDisplayItem[]
}

interface SeasonNextGpTechPanelProps {
  event: SeasonEventRecord
  circuit: Circuit | null
  /** Colunas prontas Sexta/Sábado/Domingo vindas da SeasonOverviewTab. */
  weekendColumns?: TechWeekendColumn[]
  /** Handler ORIGINAL da página (abre o CircuitDetailDialog). */
  onOpenCircuit?: () => void
}

const STATE_LABELS: Record<string, string> = {
  pendente: 'Pendente',
  em_andamento: 'Em andamento',
  concluida: 'Concluída',
}

const STATE_CLASS: Record<string, string> = {
  pendente: 'stc-ov-sess-state-pendente',
  em_andamento: 'stc-ov-sess-state-andamento',
  concluida: 'stc-ov-sess-state-concluida',
}

const DAY_CLASS: Record<string, string> = {
  Sexta: 'stc-ov-wd-sexta',
  Sábado: 'stc-ov-wd-sabado',
  Domingo: 'stc-ov-wd-domingo',
}

export function SeasonNextGpTechPanel({
  event,
  circuit,
  weekendColumns,
  onOpenCircuit,
}: SeasonNextGpTechPanelProps) {
  // Item B — hierarquia ÚNICA: nome do GP (título), depois circuito · cidade ·
  // país com bandeira. "Nome do GP" e "nome do circuito" são dados distintos;
  // quando idênticos, o circuito só aparece UMA vez (fim da duplicação
  // "Albert Park CircuitAlbert Park Circuit").
  const nomeGp = event.gp_name || event.track_name || 'Grande Prêmio'
  const nomeCircuito = circuit?.nome || event.track_name
  const mesmoNome = nomeGp === nomeCircuito
  const pais = circuit?.pais
  const cidade = circuit?.cidade
  const countryCode = circuit?.codigoPais || event.country_code

  return (
    <section className="stc-ov-panel stc-ov-tech" aria-labelledby="stc-ov-tech-title">
      <header className="stc-ov-tech-head">
        <div className="stc-ov-tech-head-main">
          <span className="stc-ov-tech-kicker">Próximo Grande Prêmio · Etapa {event.round}</span>
          <h2 id="stc-ov-tech-title" className="stc-ov-tech-title">
            {nomeGp}
          </h2>
          <div className="stc-ov-tech-sub">
            {countryCode && (
              <CountryFlag codigo={countryCode} width={22} className="stc-ov-gp-flag" />
            )}
            <span className="stc-ov-tech-circuit">
              {mesmoNome
                ? [cidade, pais].filter(Boolean).join(' · ')
                : [nomeCircuito, cidade, pais].filter(Boolean).join(' · ')}
            </span>
          </div>
        </div>
      </header>

      {(circuit?.extensaoKm ||
        circuit?.voltas ||
        typeof circuit?.rain_probability === 'number') && (
        <div className="stc-ov-tech-facts">
          {typeof circuit?.extensaoKm === 'number' && (
            <span className="stc-ov-tech-fact">
              <Timer className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
              {circuit.extensaoKm.toFixed(3)} km
            </span>
          )}
          {typeof circuit?.voltas === 'number' && (
            <span className="stc-ov-tech-fact">{circuit.voltas} voltas</span>
          )}
          {typeof circuit?.rain_probability === 'number' && (
            <span className="stc-ov-tech-fact">
              <CloudRain className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
              {circuit.rain_probability}% de chance de chuva
            </span>
          )}
        </div>
      )}

      <div className="stc-ov-weekend">
        <h3 className="stc-ov-weekend-title">Programação do fim de semana</h3>
        <div className="stc-ov-weekend-cols">
          {(weekendColumns ?? []).map((col) => (
            <div key={col.day} className={`stc-ov-weekend-col ${DAY_CLASS[col.day] ?? ''}`}>
              <h4 className="stc-ov-weekend-day">{col.day}</h4>
              {col.sessions.length === 0 ? (
                <p className="stc-ov-weekend-empty">Sem sessões programadas</p>
              ) : (
                <ul className="stc-ov-weekend-list">
                  {col.sessions.map((s) => (
                    <li key={s.code} className={`stc-ov-sess stc-ov-sess-${s.state}`}>
                      <span className="stc-ov-sess-code">{s.code}</span>
                      <span className="stc-ov-sess-name">{s.name}</span>
                      <span className={`stc-ov-sess-state ${STATE_CLASS[s.state] ?? ''}`}>
                        {STATE_LABELS[s.state] ?? s.state}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </div>

      <footer className="stc-ov-tech-foot">
        <button
          type="button"
          className="stc-ov-trace-btn"
          onClick={onOpenCircuit}
          disabled={!onOpenCircuit}
        >
          <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
          Ver detalhes do circuito
        </button>
      </footer>
    </section>
  )
}

export { formatLapTime }
