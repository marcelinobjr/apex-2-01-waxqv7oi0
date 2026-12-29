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
 *
 * CLOCK-REFRESH-02 (30/12/2026) — NUNCA MAIS RECARREGAR A PÁGINA INTEIRA.
 * Causa raiz do recarregamento constante: `carregar()` despachava
 * 'apex:game-clock-updated' e o efeito abaixo ESCUTAVA o mesmo evento chamando
 * `carregar()` de novo — a cada resposta com `gameDateSyncedFromStage` (normal
 * durante o fim de semana) a página refazia tudo, com skeleton (`setCarregando`)
 * e remontagem completa, em loop infinito. Agora:
 *  - o evento só é DESPACHADO (avisa o cabeçalho/outras telas), nunca escutado
 *    por quem o produz;
 *  - todo refetch de fundo é silencioso: sem `setCarregando(true)`, sem
 *    remover o aviso, sem tocar em resumo/notícias — só o relógio é comparado
 *    por VALOR (clockSignature) e o estado troca só se mudou de verdade;
 *  - `visibilitychange` só recarrega quando a aba VOLTA (document.hidden === false).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { careerService, type CareerRecord, type CareerStateRecord } from '@/services/career'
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

export default function CareerCentralPage() {
  const navigate = useNavigate()
  const [state, setState] = useState<CentralState | null>(null)
  const [summary, setSummary] = useState<ManagementSummary | null>(null)

  /**
   * NEWS-CENTRAL-01 (28/12/2026) — AS NOTÍCIAS TÊM CHAMADA NA CENTRAL.
   *
   * PEDIDO DO DONO: "as notícias tem que ter chamada em central".
   *
   * A Central só mostrava AGENDA e PRÓXIMO GP — o que já passou nunca aparecia.
   * O feed existe em `/noticias` (coleção `paddock_news`, alimentada por
   * `news_sync.js`); aqui é só LEITURA das três mais recentes. Sem notícia, a
   * seção diz isso — não inventa manchete.
   */
  const [noticias, setNoticias] = useState<
    Array<{ id: string; headline: string; resumo: string; round: number | null }>
  >([])

  const [carregando, setCarregando] = useState(true)
  const [avancando, setAvancando] = useState<AdvanceKind | null>(null)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [filtro, setFiltro] = useState<(typeof FILTROS)[number]['id']>('todos')

  /**
   * Assinatura por VALOR do relógio — nada de comparação por referência: o
   * backend devolve objetos novos a cada fetch, então só trocamos o estado
   * quando um campo que a tela mostra mudou de verdade.
   */
  const clockSignature = (c: CareerClock | null): string =>
    c
      ? [
          c.gameDate,
          c.phase,
          c.currentRound,
          c.totalRounds,
          c.eventId,
          c.weekendStage,
          c.nextStage,
          c.stageIndex,
          c.blocked ? 1 : 0,
          c.blockedReason,
          c.weekendFormat,
          (c.weekendPlan || []).map((d) => `${d.date}:${d.label}:${d.isCurrent ? 1 : 0}`).join('|'),
        ].join('#')
      : ''

  const stateRef = useRef(state)
  stateRef.current = state

  const carregar = useCallback(async (opts?: { silencioso?: boolean }) => {
    if (!opts?.silencioso) {
      setCarregando(true)
      setAviso(null)
    }
    const next = await loadCentralState()
    // CLOCK-REFRESH-02: em refetch de fundo, só trocamos quando a assinatura do
    // relógio mudou de verdade — sem tocar em carregando, aviso, resumo ou
    // notícias, e sem remontar nada.
    const anterior = stateRef.current
    const assinaturaAntes = clockSignature(anterior?.clock ?? null)
    if (opts?.silencioso && next.status === 'ok' && anterior?.status === 'ok') {
      if (clockSignature(next.clock) === assinaturaAntes) return
      setState((p) => (p ? { ...p, clock: next.clock } : next))
    } else {
      setState(next)
    }
    // CLOCK-STAGE-SYNC: o relógio pode ter subido para o dia canônico da etapa
    // corrente (p.ex. Corrida = domingo) mesmo com a data gravada na sexta — a
    // Central reflete o valor sincronizado devolvido pelo backend.
    // CLOCK-REFRESH-02: o evento só AVISA outras telas (cabeçalho etc.) — esta
    // página NÃO escuta o próprio evento: era o loop do recarregamento infinito.
    if (next.clock?.gameDateSyncedFromStage) {
      window.dispatchEvent(new CustomEvent('apex:game-clock-updated'))
    }

    if (next.career && !opts?.silencioso) {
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

      // NEWS-CENTRAL-01: as 3 notícias mais recentes da temporada da carreira.
      // Leitura tolerante: se a coleção negar acesso, a seção fica vazia em vez
      // de derrubar a Central.
      try {
        const anoNoticia = next.clock?.seasonYear ?? next.career.current_year
        const brutas = await pb.collection('paddock_news').getList(1, 3, {
          sort: '-published_at',
          filter: `season_year = ${Number(anoNoticia) || 0}`,
        })
        setNoticias(
          brutas.items.map((r) => {
            const rec = r as unknown as {
              id: string
              headline?: string
              body?: string
              round_number?: number
            }
            const corpo = String(rec.body || '')
              .replace(/\s+/g, ' ')
              .trim()
            return {
              id: rec.id,
              headline: String(rec.headline || 'Sem título'),
              resumo: corpo.length > 150 ? corpo.slice(0, 147).trimEnd() + '…' : corpo,
              round:
                typeof rec.round_number === 'number' && rec.round_number > 0
                  ? rec.round_number
                  : null,
            }
          }),
        )
      } catch {
        setNoticias([])
      }
    }
    setCarregando(false)
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  // CLOCK-REFRESH-01 (30/12/2026): ao VOLTAR para a Central (retorno do fim de
  // semana) e quando a aba volta a ficar visível, a Central rebusca o relógio
  // sozinha — sem exigir clique em "Avançar 1 dia" nem recarregar a página.
  // CLOCK-REFRESH-02: refetch silencioso (sem skeleton), só quando a aba VOLTA
  // a ficar visível e só se o relógio mudou de verdade; este efeito NÃO escuta
  // 'apex:game-clock-updated' — quem o dispara é esta própria página (era o loop).
  useEffect(() => {
    const recarregar = () => {
      if (document.hidden) return
      void carregar({ silencioso: true })
    }
    const onVisibilidade = () => {
      if (!document.hidden) void carregar({ silencioso: true })
    }
    window.addEventListener('focus', recarregar)
    document.addEventListener('visibilitychange', onVisibilidade)
    return () => {
      window.removeEventListener('focus', recarregar)
      document.removeEventListener('visibilitychange', onVisibilidade)
    }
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
          texto: 'Erro ao avançar a data: ' + (e instanceof Error ? e.message : String(e)),
        })
      } finally {
        setAvancando(null)
      }
    },
    [state?.career],
  )

  const clock = state?.clock ?? null
  const career = state?.career ?? null

  /** A agenda só mostra os próximos compromissos, na ordem do tempo do jogo. */
  const agenda = useMemo<AgendaItem[]>(() => {
    if (!clock) return []
    const todos = clock.agenda || []
    const filtrados =
      filtro === 'todos'
        ? todos
        : todos.filter((i) => (filtro === 'esportivo' ? isEsportivo(i) : !isEsportivo(i)))
    const proximos = filtrados.filter((i) => i.date >= clock.gameDate)
    const lista = proximos.length > 0 ? proximos : filtrados.slice(-1)
    return lista.slice(0, 12)
  }, [clock, filtro])

  /** O próximo GP: a rodada corrente ainda não disputada, senão a seguinte. */
  const proxGp = useMemo(() => {
    if (!clock) return null
    const gp =
      (clock.agenda || []).find(
        (i) => i.kind === 'GP' && i.meta?.round === clock.currentRound && i.status !== 'DONE',
      ) ||
      (clock.agenda || []).find(
        (i) =>
          i.kind === 'GP' && typeof i.meta?.round === 'number' && i.meta.round > clock.currentRound,
      ) ||
      (clock.agenda || []).find((i) => i.kind === 'GP' && i.date >= clock.gameDate)
    if (!gp) return null
    const info = buildNextGp(
      typeof gp.meta?.round === 'number' ? gp.meta.round : null,
      gp.meta?.circuitId ?? '',
      gp.meta?.format ?? clock.weekendFormat,
      gp.date,
    )
    return { item: gp, info }
  }, [clock])

  if (carregando) {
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
          <span className="apxcc-date-label">Data no jogo</span>
          <strong className="apxcc-date-value">{formatGameDate(clock.gameDate)}</strong>
          <span className="apxcc-date-week">{gameWeekday(clock.gameDate)}</span>
          <span className="apxcc-phase">{phaseLabel(clock.phase)}</span>
        </div>
      </header>

      {aviso ? (
        <div className={`apxcc-note apxcc-note--${aviso.tipo}`} role="status">
          {aviso.tipo === 'ok' ? (
            <CheckCircle2 size={16} aria-hidden="true" />
          ) : (
            <AlertTriangle size={16} aria-hidden="true" />
          )}
          <div>
            <p>{aviso.texto}</p>
            {aviso.rota ? (
              <Link className="apxcc-link" to={aviso.rota}>
                Abrir <ArrowRight size={13} aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="apxcc-grid">
        {/* B. Próxima ação */}
        <section
          className="apxcc-card apxcc-card--raised apxcc-card--next"
          aria-labelledby="cc-next"
        >
          <div className="apxcc-card-head">
            <div>
              <p className="apxcc-card-eyebrow">Próxima ação</p>
              <h2 className="apxcc-card-title" id="cc-next">
                {clock.blocked ? 'Resolver uma pendência' : 'Seguir o fim de semana'}
              </h2>
            </div>
            <ArrowRight size={16} aria-hidden="true" />
          </div>
          {clock.blocked ? (
            <>
              <p className="apxcc-muted">{clock.blockedReason}</p>
              <div className="apxcc-row">
                <Link
                  className="apxcc-btn apxcc-btn--primary"
                  to={clock.blockedRoute || '/temporada'}
                >
                  Resolver agora <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            </>
          ) : (
            <>
              <p className="apxcc-muted">
                {clock.nextStageLabel
                  ? `Próxima sessão: ${clock.nextStageLabel}.`
                  : 'Sem sessão pendente neste fim de semana.'}
              </p>
              <div className="apxcc-row">
                <Link
                  className="apxcc-btn apxcc-btn--primary"
                  to={clock.eventId ? `/temporada/fim-de-semana/${clock.eventId}` : '/temporada'}
                >
                  Entrar no fim de semana <ArrowRight size={14} aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  className="apxcc-btn"
                  disabled={avancando !== null}
                  onClick={() => void avancar('DAY')}
                >
                  {avancando === 'DAY' ? (
                    <Loader2 size={14} className="apxcc-spin" aria-hidden="true" />
                  ) : (
                    <CalendarDays size={14} aria-hidden="true" />
                  )}{' '}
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
                  )}{' '}
                  Avançar ao evento
                </button>
              </div>
            </>
          )}
          {/* WEEKEND-PLAN-01 (29/12/2026): o dono definiu o calendário do fim
              de semana — QUINTA = chegada/preparação, SEXTA = TL1 + TL2,
              SÁBADO = TL3 + Qualificação, DOMINGO = corrida. As sessões não
              são inventadas: vêm do formato real da rodada (season_events),
              agrupadas por dia pelo backend (weekendPlan do relógio). */}
          {(clock.weekendPlan || []).length > 0 ? (
            <div className="apxcc-weekend" aria-label="Plano do fim de semana">
              {clock.weekendPlan!.map((dia) => (
                <div
                  key={dia.date}
                  className={`apxcc-weekend-day${dia.isCurrent ? ' is-current' : ''}`}
                >
                  <span className="apxcc-weekend-date">
                    {formatGameDate(dia.date)} · {gameWeekday(dia.date)}
                  </span>
                  <span className="apxcc-weekend-sessions">
                    {dia.label || 'Sem sessão programada'}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </section>

        {/* C. Agenda */}
        <section className="apxcc-card apxcc-card--agenda" aria-labelledby="cc-agenda">
          <div className="apxcc-card-head">
            <div>
              <p className="apxcc-card-eyebrow">Agenda</p>
              <h2 className="apxcc-card-title" id="cc-agenda">
                Próximos compromissos
              </h2>
            </div>
            <span className="apxcc-tag">{agenda.length}</span>
          </div>

          <div className="apxcc-filters">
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

          <ol className="apxcc-timeline">
            {agenda.map((item) => (
              <li key={item.id} className={`apxcc-tl-item is-${item.status.toLowerCase()}`}>
                <span className="apxcc-tl-dot" aria-hidden="true" />
                <div className="apxcc-tl-body">
                  <span className="apxcc-tl-date">{formatGameDate(item.date)}</span>
                  <span className="apxcc-tl-title">{tituloDoItem(item)}</span>
                  <span className="apxcc-tl-meta">{item.ownerModule}</span>
                </div>
              </li>
            ))}
            {agenda.length === 0 ? (
              <li className="apxcc-muted">Nenhum compromisso neste filtro.</li>
            ) : null}
          </ol>

          <Link className="apxcc-link" to="/temporada">
            Calendário completo <ChevronRight size={13} aria-hidden="true" />
          </Link>
        </section>

        {/* E. Próximo GP */}
        <section className="apxcc-card apxcc-card--raised apxcc-card--gp" aria-labelledby="cc-gp">
          <div className="apxcc-card-head">
            <div>
              <p className="apxcc-card-eyebrow">Próximo GP</p>
              <h2 className="apxcc-card-title" id="cc-gp">
                {proxGp?.info.status === 'ok' ? proxGp.info.name : 'Indisponível'}
              </h2>
            </div>
            {proxGp?.info.round ? (
              <span className="apxcc-tag">Rodada {proxGp.info.round}</span>
            ) : null}
          </div>

          {proxGp?.info.status === 'ok' ? (
            <>
              {proxGp.info.photo ? (
                <img
                  className="apxcc-gp-photo"
                  src={proxGp.info.photo}
                  alt={`Vista do circuito ${proxGp.info.name}`}
                  loading="lazy"
                />
              ) : null}
              <dl className="apxcc-kv">
                <dt>País</dt>
                <dd>{proxGp.info.country}</dd>
                <dt>Data</dt>
                <dd>{formatGameDate(proxGp.info.date)}</dd>
                <dt>Formato</dt>
                <dd>{proxGp.info.format === 'SPRINT' ? 'GP com Sprint' : 'GP convencional'}</dd>
                <dt>Voltas</dt>
                <dd>{proxGp.info.laps ?? '—'}</dd>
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
            <p className="apxcc-muted">{proxGp?.info.motivo || 'Nenhum GP futuro na agenda.'}</p>
          )}
        </section>

        {/* G. Notícias (NEWS-CENTRAL-01) */}
        <section className="apxcc-card apxcc-card--news" aria-labelledby="cc-news">
          <div className="apxcc-card-head">
            <div>
              <p className="apxcc-card-eyebrow">Paddock</p>
              <h2 className="apxcc-card-title" id="cc-news">
                Notícias
              </h2>
            </div>
            {noticias.length > 0 ? <span className="apxcc-tag">{noticias.length}</span> : null}
          </div>

          {noticias.length === 0 ? (
            <p className="apxcc-muted">
              Nenhuma notícia publicada nesta temporada. O feed é alimentado pelo que acontece nas
              provas — nada é inventado aqui.
            </p>
          ) : (
            <ul className="apxcc-decisions">
              {noticias.map((n) => (
                <li key={n.id} className="apxcc-decision">
                  <div>
                    <span className="apxcc-dec-kind apxcc-dec-kind--informativa">
                      {n.round ? `R${n.round}` : 'Paddock'}
                    </span>
                    <strong className="apxcc-dec-title">{n.headline}</strong>
                    {n.resumo ? <p className="apxcc-muted">{n.resumo}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <Link className="apxcc-link" to="/noticias">
            Ver todas as notícias <ChevronRight size={13} aria-hidden="true" />
          </Link>
        </section>

        {/* F. Resumo de gestão */}
        <section className="apxcc-card apxcc-card--summary" aria-labelledby="cc-su">
          <div className="apxcc-card-head">
            <div>
              <p className="apxcc-card-eyebrow">Gestão</p>
              <h2 className="apxcc-card-title" id="cc-su">
                Resumo da equipe
              </h2>
            </div>
            <Gauge size={16} aria-hidden="true" />
          </div>

          {!summary ? (
            <p className="apxcc-muted">Resumo indisponível no momento.</p>
          ) : (
            <div className="apxcc-sum-grid">
              <div className="apxcc-sum-item">
                <span className="apxcc-sum-label">
                  <Coins size={12} aria-hidden="true" /> Caixa
                </span>
                <strong>
                  {typeof summary.cash === 'number'
                    ? `US$ ${summary.cash.toLocaleString('pt-BR')}`
                    : 'Indisponível'}
                </strong>
              </div>
              <div className="apxcc-sum-item">
                <span className="apxcc-sum-label">
                  <Wrench size={12} aria-hidden="true" /> Peças em risco
                </span>
                <strong>
                  {typeof summary.carsAtRisk === 'number' ? summary.carsAtRisk : 'Indisponível'}
                </strong>
              </div>
              <div className="apxcc-sum-item">
                <span className="apxcc-sum-label">
                  <Flag size={12} aria-hidden="true" /> Pontos
                </span>
                <strong>
                  {typeof summary.points === 'number' ? summary.points : 'Indisponível'}
                </strong>
              </div>
              <div className="apxcc-sum-item">
                <span className="apxcc-sum-label">
                  <CircleDot size={12} aria-hidden="true" /> P&D
                </span>
                <strong>
                  {typeof summary.rdActive === 'number' ? summary.rdActive : 'Indisponível'}
                </strong>
              </div>
            </div>
          )}

          {summary && summary.drivers.length > 0 ? (
            <div className="apxcc-drivers">
              {summary.drivers.map((d) => (
                <div key={d.id} className="apxcc-driver">
                  <span>{d.name}</span>
                  <span className="apxcc-muted">
                    {d.role}
                    {d.endSeason ? ` · até ${d.endSeason}` : ''}
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          <div className="apxcc-row">
            <Link className="apxcc-btn" to="/equipe/financas">
              Finanças
            </Link>
            <Link className="apxcc-btn" to="/equipe/carro">
              Carro
            </Link>
            <Link className="apxcc-btn" to="/equipe/instalacoes">
              Instalações
            </Link>
          </div>
        </section>
      </div>
    </div>
  )
}
