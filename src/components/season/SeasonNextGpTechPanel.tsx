/**
 * UX-08 — PAINEL TÉCNICO do próximo GP (coluna direita da Visão geral).
 *
 * Apresentação exclusiva sobre o contrato REAL do evento:
 *  - Cabeçalho com hierarquia ÚNICA (item B): nome do GP → circuito · país,
 *    com bandeira — sem repetição "NomeNome · País";
 *  - TRAÇADO PERMANENTE (correção final UX-08): o SVG canônico aparece
 *    FIXO no canto superior direito do cabeçalho, sem clique nenhum. É o
 *    MESMO asset e a MESMA fonte do painel de detalhes existente
 *    (CircuitDetailDialog: `circuit.svgPath || circuit.imagem`), com
 *    tratamento APENAS na camada de apresentação (filtro branco de alto
 *    contraste — regra permanente APEX-CIRCUIT-CONTRAST-01; o SVG canônico
 *    não é alterado);
 *  - INDICADORES TÉCNICOS completos direto na página (correção final):
 *    ETAPA (X de Y), VOLTAS, EXTENSÃO e SENTIDO do catálogo canônico
 *    (src/data/game.ts); TEMPERATURA do estado REAL do evento
 *    (event.weather — identificada como pista/ar, sem fallback ilustrativo);
 *    CHUVA com percentual SOMENTE da fonte legítima do catálogo
 *    (circuit.rain_probability) — NUNCA derivado da condição SECO/CHUVA_*;
 *    sem percentual, apresenta a condição disponível ou indisponibilidade;
 *  - Programação do fim de semana em TRÊS COLUNAS (item C): Sexta / Sábado /
 *    Domingo, recebida pronta de SeasonOverviewTab (weekendColumns), derivada
 *    do contrato real do formato (sessions_planned/getWeekendSessions) e dos
 *    estados persistidos (getWeekendSessionTrail) — o TL3 canônico cai no
 *    Sábado; a sequência efetiva da Sprint continua vinda do Race Engine,
 *    que NÃO é modificado;
 *  - SEM acesso a "Detalhes"/"Ver calendário": os comandos da Visão geral
 *    ficam uma única vez na região inferior, em SeasonOverviewTab.
 *
 * Nada aqui toca motor esportivo, resultados ou persistência.
 */
import { CloudRain, Thermometer } from 'lucide-react'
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
  /** Total de etapas da temporada (SeasonRecord.total_rounds) — ETAPA X de Y. */
  totalRounds: number
  /** Colunas prontas Sexta/Sábado/Domingo vindas da SeasonOverviewTab. */
  weekendColumns?: TechWeekendColumn[]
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

/** Rótulos do sentido de corrida — catálogo canônico, nada inventado. */
const SENTIDO_LABELS: Record<Circuit['sentidoCorrida'], string> = {
  horario: 'Horário',
  'anti-horario': 'Anti-horário',
  misto: 'Misto',
}

/** Rótulos da condição meteorológica persistida no evento (estado REAL). */
const CONDITION_LABELS: Record<string, string> = {
  SECO: 'Seco',
  CHUVA_LEVE: 'Chuva leve',
  CHUVA_FORTE: 'Chuva forte',
  NUBLADO: 'Nublado',
}

export function SeasonNextGpTechPanel({
  event,
  circuit,
  totalRounds,
  weekendColumns,
}: SeasonNextGpTechPanelProps) {
  // Item B — hierarquia ÚNICA: nome do GP (título), depois circuito · cidade ·
  // país com bandeira. "Nome do GP" e "nome do circuito" são dados distintos;
  // quando idênticos, o circuito só aparece UMA vez (fim da duplicação
  // "Albert Park CircuitAlbert Park Circuit").
  const nomeGp = event.track_name || 'Grande Prêmio'
  const nomeCircuito = circuit?.nome || event.track_name
  const mesmoNome = nomeGp === nomeCircuito
  const pais = circuit?.pais
  const cidade = circuit?.cidade
  const countryCode = circuit?.codigoPais || event.country_code

  // Traçado permanente: MESMO asset e MESMA fonte do CircuitDetailDialog.
  const traceSrc = circuit?.svgPath || circuit?.imagem

  // Estado meteorológico REAL do evento (sem cálculo novo, sem ilustração).
  const weather = event.weather

  return (
    <section className="stc-ov-panel stc-ov-tech" aria-labelledby="stc-ov-tech-title">
      <header className="stc-ov-tech-head">
        <div className="stc-ov-tech-head-main">
          <span className="stc-ov-tech-kicker">
            Próximo Grande Prêmio · Etapa {event.round} de {totalRounds}
          </span>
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
        {traceSrc && (
          <img
            src={traceSrc}
            alt={`Traçado do circuito ${nomeCircuito}`}
            width={132}
            height={84}
            loading="lazy"
            className="stc-ov-tech-trace-img"
          />
        )}
      </header>

      <dl className="stc-ov-tech-facts">
        <div className="stc-ov-tech-fact">
          <dt className="stc-ov-fact-label">Etapa</dt>
          <dd className="stc-ov-fact-value">
            {event.round} de {totalRounds}
          </dd>
        </div>
        {typeof circuit?.voltas === 'number' && (
          <div className="stc-ov-tech-fact">
            <dt className="stc-ov-fact-label">Voltas</dt>
            <dd className="stc-ov-fact-value">{circuit.voltas}</dd>
          </div>
        )}
        {typeof circuit?.extensaoKm === 'number' && (
          <div className="stc-ov-tech-fact">
            <dt className="stc-ov-fact-label">Extensão</dt>
            <dd className="stc-ov-fact-value">{circuit.extensaoKm.toFixed(3)} km</dd>
          </div>
        )}
        {circuit && (
          <div className="stc-ov-tech-fact">
            <dt className="stc-ov-fact-label">Sentido</dt>
            <dd className="stc-ov-fact-value">{SENTIDO_LABELS[circuit.sentidoCorrida]}</dd>
          </div>
        )}
        <div className="stc-ov-tech-fact">
          <dt className="stc-ov-fact-label">
            <Thermometer className="w-3 h-3 text-orange-300" aria-hidden="true" />
            Temperatura
          </dt>
          <dd className="stc-ov-fact-value">
            {weather ? `Pista ${weather.trackTempC}°C · Ar ${weather.airTempC}°C` : 'Indisponível'}
          </dd>
        </div>
        <div className="stc-ov-tech-fact">
          <dt className="stc-ov-fact-label">
            <CloudRain className="w-3 h-3 text-cyan-300" aria-hidden="true" />
            Chuva
          </dt>
          <dd className="stc-ov-fact-value">
            {typeof circuit?.rain_probability === 'number'
              ? `${circuit.rain_probability}%`
              : weather
                ? (CONDITION_LABELS[weather.condition] ?? weather.condition)
                : 'Indisponível'}
          </dd>
        </div>
      </dl>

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
    </section>
  )
}
