/**
 * APEX_21 / R02 — CENTRAL DE CARREIRA (/central-carreira)
 *
 * Ponto de partida do jogador com carreira ativa. Responde a três perguntas:
 *   1. Em que DIA do jogo eu estou e em que fase da temporada?
 *   2. Qual é a PRÓXIMA AÇÃO válida agora?
 *   3. O que aconteceu e o que precisa da minha decisão?
 *
 * NÃO processa esporte (pontos, dinheiro, peça, homologação), NÃO usa a data do
 * aparelho, NÃO inventa data/GP/saldo/decisão, e NÃO substitui Minha Equipe,
 * Temporada ou Universo — aponta para eles.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  ChevronRight,
  CircleDot,
  Coins,
  Flag,
  Gauge,
  Loader2,
  RefreshCw,
  Wrench,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { careerService, type CareerStateRecord } from '@/services/career'
import type { SeasonRecord } from '@/services/teamManagement'
import {
  advanceCareerClock,
  formatGameDate,
  gameWeekday,
  loadCentralState,
  phaseLabel,
  type AgendaItem,
  type CareerClock,
  type CentralState,
} from '@/services/careerCentralService'
import {
  buildNextGp,
  loadManagementSummary,
  managedTeamCode,
  managedTeamLabel,
  tituloDoItem,
  type ManagementSummary,
} from '@/services/careerCentralData'
import '@/design-system/career-central.css'

type AdvanceKind = 'DAY' | 'EVENT' | 'GP'
type Aviso = { tipo: 'erro' | 'info' | 'ok'; texto: string; rota?: string }

const FILTROS = [
  { id: 'todos', label: 'Tudo' },
  { id: 'esportivo', label: 'Esportivo' },
  { id: 'gestao', label: 'Gestão' },
] as const

/**
 * Compromisso esportivo × compromisso de gestão.
 *
 * Todo item da agenda é datado; o que muda é o tipo. `meta.type` manda quando
 * existe (o backend marca GESTAO nos itens de P&D, obras e contratos) e, para
 * os itens antigos sem esse campo, o critério é o formato do GP.
 */
const isEsportivo = (item: AgendaItem) => {
  const tipo = item.meta?.type
  if (tipo === 'GESTAO') return false
  if (tipo === 'ESPORTIVO') return true
  return item.kind === 'GP'
}

const brl = (v: number | null) =>
  v === null
    ? '—'
    : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

export default function CareerCentralPage() {
  const navigate = useNavigate()
  const [state, setState] = useState<CentralState | null>(null)
  const [summary, setSummary] = useState<ManagementSummary | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [avancando, setAvancando] = useState<AdvanceKind | null>(null)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [filtro, setFiltro] = useState<(typeof FILTROS)[number]['id']>('todos')

  const carregar = useCallback(async () => {
    setCarregando(true)
    setAviso(null)
    const next = await loadCentralState()
    setState(next)

    if (next.career) {
      // Lido aqui (não do estado de render) para o resumo receber o valor real
      // já na primeira carga.
      let st: CareerStateRecord | null = null
      try {
        st = await careerService.getCareerState(next.career.id)
      } catch {
        st = null
      }

      let sn: SeasonRecord | null = null
      try {
        const ano = next.clock?.seasonYear ?? next.career.current_year
        sn = await pb
          .collection('seasons')
          .getFirstListItem<SeasonRecord>(`career_id = "${next.career.id}" && year = ${ano}`)
      } catch {
        sn = null
      }

      setSummary(next.clock ? await loadManagementSummary(next.career, st, sn) : null)
    }
    setCarregando(false)
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const avancar = useCallback(
    async (kind: AdvanceKind) => {
      if (!state?.career) return
      setAvancando(kind)
      setAviso(null)
      try {
        const res = await advanceCareerClock(state.career.id, kind)
        if (!res.ok) {
          setAviso({
            tipo: 'info',
            texto: res.message || 'Não foi possível avançar agora.',
            rota: res.route,
          })
          if (res.clock) setState((p) => (p ? { ...p, clock: res.clock! } : p))
        } else if (res.clock) {
          const clock: CareerClock = res.clock
          setState((p) => (p ? { ...p, clock } : p))
          setAviso({
            tipo: 'ok',
            texto: res.alreadyApplied
              ? 'Esse avanço já havia sido aplicado — a data não andou duas vezes.'
              : `Data avançada para ${formatGameDate(clock.gameDate)}.`,
          })
        }
      } catch (e) {
        setAviso({
          tipo: 'erro',
          texto: 'Falha ao avançar: ' + (e instanceof Error ? e.message : String(e)),
        })
      } finally {
        setAvancando(null)
      }
    },
    [state],
  )

  const clock = state?.clock ?? null
  const career = state?.career ?? null

  // Quando a data do jogo JÁ é o dia do próximo GP, avançar a data seria inútil
  // (e avançar por cima do GP é justamente o que não pode). A ação correta é
  // entrar no evento — a corrida não pode ser pulada pelo relógio.
  const diaDoGp = Boolean(
    clock &&
    clock.nextEvent &&
    clock.nextEvent.kind === 'GP' &&
    clock.nextEvent.date === clock.gameDate,
  )

  /**
   * Agenda visível: começa no que ainda vai acontecer.
   *
   * A temporada inteira está na linha do tempo (24 GPs + gestão), mas abrir no
   * primeiro GP de março escondia o que interessa: os próximos compromissos.
   * Ficamos com UMA entrada anterior como contexto do que acabou de passar.
   */
  const agenda = useMemo(() => {
    if (!clock) return []
    const todos = clock.agenda || []
    const filtrados =
      filtro === 'esportivo'
        ? todos.filter((i) => isEsportivo(i))
        : filtro === 'gestao'
          ? todos.filter((i) => !isEsportivo(i))
          : todos

    const proximo = filtrados.findIndex((i) => i.date >= clock.gameDate)
    if (proximo <= 0) return filtrados
    return filtrados.slice(proximo - 1)
  }, [clock, filtro])

  /**
   * Próximo GP.
   *
   * CLOCK-RECONCILE-01 (27/12/2026). Duas correções, na mesma conta:
   *
   * 1. A escolha é pela RODADA, não pela data. A versão anterior pegava o
   *    primeiro GP com `date >= gameDate`; com a data presa em 7 de março, o
   *    primeiro "no futuro" era o da RODADA 1 e a Central anunciava Albert Park
   *    na quinta etapa ("o circuito está errado").
   * 2. O backend já manda `nextEvent` pela rodada. Aqui só se usa o fallback
   *    quando ele não vem.
   *
   * A data do card continua sendo a data daquele GP no calendário projetado.
   */
  const proximoGp = useMemo(() => {
    if (!clock) return null
    const daRodadaCorrente = (clock.agenda || []).find(
      (i) => i.kind === 'GP' && i.meta?.round === clock.currentRound && i.status !== 'DONE',
    )
    const daFrente = (clock.agenda || []).find(
      (i) =>
        i.kind === 'GP' && typeof i.meta?.round === 'number' && i.meta.round > clock.currentRound,
    )
    const porData = (clock.agenda || []).find((i) => i.kind === 'GP' && i.date >= clock.gameDate)
    const ref =
      clock.nextEvent?.kind === 'GP'
        ? clock.nextEvent
        : daRodadaCorrente || daFrente || porData || null
    if (!ref) return null
    return buildNextGp(
      ref.meta?.round ?? null,
      ref.meta?.circuitId ?? '',
      ref.meta?.format ?? clock.weekendFormat,
      ref.date,
    )
  }, [clock])

  if (carregando && !state) {
    return (
      <div className="apxcc-page">
        <div className="apxcc-stack" role="status" aria-live="polite" aria-busy="true">
          <div className="apxcc-skeleton" />
          <div className="apxcc-skeleton" />
          <p className="apxcc-muted">
            <Loader2 size={14} className="apxcc-spin" aria-hidden="true" /> Carregando o momento da
            carreira…
          </p>
        </div>
      </div>
    )
  }

  if (state && (state.status === 'sem-carreira' || state.status === 'sem-estado')) {
    return (
      <div className="apxcc-page">
        <div className="apxcc-empty">
          <Flag size={28} aria-hidden="true" />
          <h1 className="apxcc-empty-title">
            {state.status === 'sem-carreira'
              ? 'Nenhuma carreira ativa'
              : 'Carreira sem estado inicial'}
          </h1>
          <p className="apxcc-muted">{state.motivo}</p>
          <div className="apxcc-row">
            <Link className="apxcc-btn apxcc-btn--primary" to="/carreiras">
              Ir para Carreiras
            </Link>
            <Link className="apxcc-btn" to="/painel">
              Painel
            </Link>
          </div>
        </div>
      </div>
    )
  }

  if (state?.status === 'erro') {
    return (
      <div className="apxcc-page">
        <div className="apxcc-note apxcc-note--error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <strong>Não foi possível carregar a Central</strong>
            <p>{state.motivo}</p>
            <button type="button" className="apxcc-btn" onClick={() => void carregar()}>
              <RefreshCw size={14} aria-hidden="true" /> Tentar de novo
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (!clock || !career) return null

  return (
    <div className="apxcc-page">
      {/* A. Cabeçalho */}
      <header className="apxcc-head">
        <div className="apxcc-head-main">
          <p className="apxcc-eyebrow">
            Central de Carreira{managedTeamCode(career) ? ` · ${managedTeamCode(career)}` : ''}
          </p>
          <h1 className="apxcc-title">{managedTeamLabel(career)}</h1>
          <p className="apxcc-sub">
            {career.name} · temporada {clock.seasonYear}
            {clock.totalRounds > 0 ? ` · rodada ${clock.currentRound} de ${clock.totalRounds}` : ''}
          </p>
        </div>
        <div className="apxcc-date-card">
          <span className="apxcc-date-label">Data do jogo</span>
          <strong className="apxcc-date-value">{formatGameDate(clock.gameDate)}</strong>
          <span className="apxcc-date-week">{gameWeekday(clock.gameDate)}</span>
          <span className="apxcc-phase">{phaseLabel(clock.phase)}</span>
        </div>
      </header>

      {state.status === 'sem-calendario' ? (
        <div className="apxcc-note apxcc-note--warn">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <strong>Agenda não disponível</strong>
            <p>{state.motivo}</p>
          </div>
        </div>
      ) : null}

      {aviso ? (
        <div
          className={
            aviso.tipo === 'erro'
              ? 'apxcc-note apxcc-note--error'
              : aviso.tipo === 'ok'
                ? 'apxcc-note apxcc-note--ok'
                : 'apxcc-note apxcc-note--info'
          }
          role={aviso.tipo === 'erro' ? 'alert' : 'status'}
        >
          {aviso.tipo === 'ok' ? (
            <CheckCircle2 size={16} aria-hidden="true" />
          ) : (
            <AlertTriangle size={16} aria-hidden="true" />
          )}
          <div>
            <p>{aviso.texto}</p>
            {aviso.rota ? (
              <button type="button" className="apxcc-btn" onClick={() => navigate(aviso.rota!)}>
                Ir para o próximo passo <ArrowRight size={14} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* B. Próxima ação */}
      <section className="apxcc-next" aria-labelledby="cc-next">
        <div>
          <p className="apxcc-card-eyebrow">Próxima ação</p>
          <h2 className="apxcc-next-title" id="cc-next">
            {clock.blocked
              ? 'Concluir a etapa em andamento'
              : clock.phase === 'POST_GP'
                ? 'Seguir para o próximo compromisso'
                : clock.phase === 'GP_PREP'
                  ? `Próxima sessão: ${clock.nextStageLabel || 'GP'}`
                  : 'Avançar a carreira'}
          </h2>
          <p className="apxcc-muted">
            {clock.blocked
              ? clock.blockedReason
              : clock.phase === 'GP_PREP'
                ? `Sequência do fim de semana: ${clock.stageIndex + 1} de ${clock.stageTotal}. As sessões são disputadas na tela do evento — a data não pula o GP.`
                : 'Avançar move a data do jogo e processa só o que é devido. Etapa obrigatória interrompe o salto.'}
          </p>
        </div>
        <div className="apxcc-actions">
          {clock.blocked || diaDoGp || clock.phase === 'GP_PREP' ? (
            <button
              type="button"
              className="apxcc-btn apxcc-btn--primary"
              onClick={() =>
                navigate(
                  clock.blockedRoute ||
                    (clock.eventId ? `/temporada/fim-de-semana/${clock.eventId}` : '/temporada'),
                )
              }
            >
              {clock.blocked
                ? 'Continuar o fim de semana'
                : diaDoGp
                  ? 'Disputar o GP desta rodada'
                  : `Ir para ${clock.nextStageLabel || 'a próxima sessão'}`}
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          ) : (
            <>
              <button
                type="button"
                className="apxcc-btn apxcc-btn--primary"
                disabled={avancando !== null}
                onClick={() => void avancar('DAY')}
              >
                {avancando === 'DAY' ? (
                  <Loader2 size={14} className="apxcc-spin" aria-hidden="true" />
                ) : (
                  <CalendarDays size={14} aria-hidden="true" />
                )}
                Avançar 1 dia
              </button>
              <button
                type="button"
                className="apxcc-btn"
                disabled={avancando !== null}
                onClick={() => void avancar('EVENT')}
              >
                {avancando === 'EVENT' ? (
                  <Loader2 size={14} className="apxcc-spin" aria-hidden="true" />
                ) : (
                  <CalendarRange size={14} aria-hidden="true" />
                )}
                Até o próximo evento
              </button>
              {clock.nextEvent?.kind === 'GP' ? (
                <button
                  type="button"
                  className="apxcc-btn"
                  disabled={avancando !== null}
                  onClick={() => void avancar('GP')}
                >
                  {avancando === 'GP' ? (
                    <Loader2 size={14} className="apxcc-spin" aria-hidden="true" />
                  ) : (
                    <Flag size={14} aria-hidden="true" />
                  )}
                  Até o próximo GP
                </button>
              ) : null}
            </>
          )}
          <Link className="apxcc-btn apxcc-btn--ghost" to="/temporada">
            Abrir Temporada
          </Link>
        </div>
      </section>

      <div className="apxcc-grid">
        {/* C. Agenda */}
        <section className="apxcc-card" aria-labelledby="cc-agenda">
          <div className="apxcc-card-head">
            <div>
              <p className="apxcc-card-eyebrow">Agenda</p>
              <h2 className="apxcc-card-title" id="cc-agenda">
                Linha do tempo da temporada
              </h2>
            </div>
            <span className="apxcc-tag">
              {agenda.length} de {clock.agenda.length} compromissos
            </span>
          </div>

          <div className="apxcc-filters" role="group" aria-label="Filtrar a agenda">
            {FILTROS.map((f) => (
              <button
                key={f.id}
                type="button"
                className="apxcc-filter"
                aria-pressed={filtro === f.id}
                onClick={() => setFiltro(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>

          {agenda.length === 0 ? (
            <p className="apxcc-muted">Nenhum compromisso para este filtro.</p>
          ) : (
            <ol className="apxcc-timeline">
              {agenda.slice(0, 8).map((item) => (
                <li
                  key={item.id}
                  className={
                    'apxcc-tl-item' +
                    (item.date < clock.gameDate ? ' is-past' : '') +
                    (item.date === clock.gameDate ? ' is-today' : '')
                  }
                >
                  <span className="apxcc-tl-dot" aria-hidden="true" />
                  <div className="apxcc-tl-body">
                    <span className="apxcc-tl-date">{formatGameDate(item.date)}</span>
                    <span className="apxcc-tl-title">{tituloDoItem(item)}</span>
                    <span className="apxcc-tl-meta">
                      {/* APEX_21: "Rodada atual" fala do GP em disputa, não da data.
                          O item corrente é o da rodada vigente e ele pode estar
                          dias à frente da data do jogo (hoje é 20/05 e o GP da
                          rodada 12 é 24/05). Escrever "Hoje" afirmava o que os
                          dados não dizem. */}
                      {item.status === 'DONE'
                        ? 'Concluído'
                        : item.status === 'CURRENT'
                          ? 'Rodada atual'
                          : 'Planejado'}
                      {item.kind === 'CONTRATO' ? ' · Fim de temporada' : ''}
                      {item.meta?.detail ? ' · ' + item.meta.detail : ''}
                      {item.meta?.format === 'SPRINT' ? ' · Sprint' : ''}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          )}

          <Link className="apxcc-link" to="/radar-temporada">
            Ver o radar da temporada <ChevronRight size={14} aria-hidden="true" />
          </Link>
        </section>

        {/* E. Próximo GP */}
        <section className="apxcc-card apxcc-card--raised" aria-labelledby="cc-gp">
          <div className="apxcc-card-head">
            <div>
              <p className="apxcc-card-eyebrow">Próximo GP</p>
              <h2 className="apxcc-card-title" id="cc-gp">
                {proximoGp?.status === 'ok' ? proximoGp.name : 'Indisponível'}
              </h2>
            </div>
            {proximoGp?.round ? <span className="apxcc-tag">Rodada {proximoGp.round}</span> : null}
          </div>

          {proximoGp?.status === 'ok' ? (
            <>
              {proximoGp.photo ? (
                <img
                  className="apxcc-gp-photo"
                  src={proximoGp.photo}
                  alt={`Vista do circuito ${proximoGp.name}`}
                  loading="lazy"
                />
              ) : null}
              <dl className="apxcc-kv">
                <dt>País</dt>
                <dd>{proximoGp.country}</dd>
                <dt>Data</dt>
                <dd>{formatGameDate(proximoGp.date)}</dd>
                <dt>Formato</dt>
                <dd>{proximoGp.format === 'SPRINT' ? 'GP com Sprint' : 'GP convencional'}</dd>
                <dt>Voltas</dt>
                <dd>{proximoGp.laps ?? '—'}</dd>
              </dl>
              <div className="apxcc-row">
                <Link className="apxcc-btn apxcc-btn--primary" to="/temporada">
                  Entrar no fim de semana <ArrowRight size={14} aria-hidden="true" />
                </Link>
                <Link className="apxcc-btn" to="/equipe/pneus">
                  <CircleDot size={14} aria-hidden="true" /> Pneus
                </Link>
              </div>
            </>
          ) : (
            <p className="apxcc-muted">
              {proximoGp?.motivo || 'Nenhum GP futuro na agenda projetada.'}
            </p>
          )}
        </section>

        {/* D. Decisões */}
        <section className="apxcc-card" aria-labelledby="cc-dec">
          <div className="apxcc-card-head">
            <div>
              <p className="apxcc-card-eyebrow">Decisões</p>
              <h2 className="apxcc-card-title" id="cc-dec">
                Pendências reais
              </h2>
            </div>
            <span className="apxcc-tag">{summary?.decisions.length ?? 0}</span>
          </div>

          {!summary || summary.decisions.length === 0 ? (
            <p className="apxcc-muted">
              Nenhuma decisão pendente comprovada nesta carreira. A Central só mostra o que existe
              de fato — não gera alerta para parecer ativa.
            </p>
          ) : (
            <ul className="apxcc-decisions">
              {summary.decisions.map((d) => (
                <li key={d.id} className="apxcc-decision">
                  <div>
                    <span className={`apxcc-dec-kind apxcc-dec-kind--${d.kind}`}>{d.kind}</span>
                    <strong className="apxcc-dec-title">{d.title}</strong>
                    <p className="apxcc-muted">{d.detail}</p>
                    <span className="apxcc-dec-owner">{d.owner}</span>
                  </div>
                  <Link className="apxcc-btn apxcc-btn--sm" to={d.route}>
                    Resolver <ArrowRight size={12} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* F. Resumo de gestão */}
        <section className="apxcc-card" aria-labelledby="cc-sum">
          <div className="apxcc-card-head">
            <div>
              <p className="apxcc-card-eyebrow">Gestão</p>
              <h2 className="apxcc-card-title" id="cc-sum">
                Resumo da equipe
              </h2>
            </div>
          </div>

          <div className="apxcc-sum-grid">
            <div className="apxcc-sum-item">
              <Gauge size={15} aria-hidden="true" />
              <span className="apxcc-sum-label">Mundial</span>
              <strong>
                {summary?.position ? `${summary.position}º · ${summary.points ?? 0} pts` : '—'}
              </strong>
              <Link to="/temporada" className="apxcc-link apxcc-link--sm">
                Temporada
              </Link>
            </div>
            <div className="apxcc-sum-item">
              <Coins size={15} aria-hidden="true" />
              <span className="apxcc-sum-label">Caixa</span>
              <strong>{brl(summary?.cash ?? null)}</strong>
              <Link to="/equipe/financas" className="apxcc-link apxcc-link--sm">
                Finanças
              </Link>
            </div>
            <div className="apxcc-sum-item">
              <Wrench size={15} aria-hidden="true" />
              <span className="apxcc-sum-label">P&amp;D</span>
              <strong>
                {summary?.rdActive !== null && summary?.rdActive !== undefined
                  ? `${summary.rdActive} em curso · ${summary.rdReady ?? 0} pronto(s)`
                  : '—'}
              </strong>
              <Link to="/equipe/projetos" className="apxcc-link apxcc-link--sm">
                Projetos
              </Link>
            </div>
            <div className="apxcc-sum-item">
              <CircleDot size={15} aria-hidden="true" />
              <span className="apxcc-sum-label">Teto</span>
              <strong>
                {summary?.capUsed !== null && summary?.capBudget
                  ? `${brl(summary.capUsed)} / ${brl(summary.capBudget)}`
                  : '—'}
              </strong>
              <Link to="/equipe/financas" className="apxcc-link apxcc-link--sm">
                Teto
              </Link>
            </div>
          </div>

          {summary && summary.unavailable.length > 0 ? (
            <details className="apxcc-details">
              <summary>O que está indisponível agora</summary>
              <ul>
                {summary.unavailable.map((m, i) => (
                  <li key={i} className="apxcc-muted">
                    {m}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          {summary && summary.drivers.length > 0 ? (
            <div className="apxcc-drivers">
              <p className="apxcc-card-eyebrow">Pilotos</p>
              {summary.drivers.map((d) => (
                <div key={d.id} className="apxcc-driver">
                  <span>{d.name}</span>
                  <span className="apxcc-muted">
                    {d.role.replace('_', ' ').toLowerCase()}
                    {d.endSeason ? ` · até ${d.endSeason}` : ''}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  )
}
