/**
 * APEX_21 / R02 — CENTRAL DE CARREIRA (/central-carreira)
 *
 * UX-CENTRAL-02 — Fatia 2 (linhas 1–4 da prancha):
 *   Linha 1  Cabeçalho de navegação (logo APEX, Central / Minha equipe /
 *            Temporada / Gestão, perfil do manager à direita).
 *   Linha 2  Identificação da carreira (emblema, título, equipe, temporada,
 *            etapa atual/total) + data dinâmica do jogo e status.
 *   Linha 3  Card dominante "Próximo Grande Prêmio" (foto, bandeira, nome,
 *            data, voltas, contagem regressiva, botões) + programação
 *            compacta do fim de semana (weekendPlan do relógio).
 *   Linha 4  Faixa de indicadores (Caixa, Pontos, Peças em risco, P&D).
 * COMP-5 (30/12/2026) — "Próximos compromissos" mostra SÓ os 5 eventos mais
 * próximos no tempo, independente do tipo (corrida, entrega de peça,
 * entrega de projeto P&D, contrato, patrocínio…), ordenados por data.
 * O painel de notícias não muda.
 * As linhas 5 (Minha equipe / Próximos GPs / Paddock) são da Fatia 3; as
 * regiões existentes (Agenda, Resumo, Notícias) permanecem intactas abaixo.
 *
 * NÃO processa esporte, NÃO usa a data do aparelho, NÃO inventa dado: campo
 * ausente vira "indisponível", nunca zero ou sucesso fictício.
 *
 * CLOCK-REFRESH-02 (30/12/2026) — NUNCA MAIS RECARREGAR A PÁGINA INTEIRA.
 * Causa raiz do recarregamento constante: `carregar()` despachava
 * 'apex:game-clock-updated' e o efeito abaixo ESCUTAVA o mesmo evento chamando
 * `carregar()` de novo — loop infinito. Agora: o evento só é DESPACHADO; todo
 * refetch de fundo é silencioso e comparado por VALOR (clockSignature); o
 * estado só troca quando um campo exibido mudou de verdade.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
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
  FlaskConical,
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
  managedTeamLabel,
  tituloDoItem,
  type ManagementSummary,
} from '@/services/careerCentralData'
import { resolveTeamEmblem } from '@/services/assetsResolver'
import { brandAsset } from '@/data/brandAssets'
import CountryFlag from '@/components/career/CountryFlag'
import '@/design-system/career-central.css'
import '@/design-system/career-central-fatia2.css'

type AdvanceKind = 'DAY' | 'EVENT' | 'GP'
type Aviso = { tipo: 'erro' | 'info' | 'ok'; texto: string; rota?: string }

const FILTROS = [
  { id: 'todos', label: 'Tudo' },
  { id: 'esportivo', label: 'Esportivo' },
  { id: 'gestao', label: 'Gestão' },
] as const

/** Navegação da linha 1: rotas existentes do app, sem acessos novos inventados. */
const NAV_GESTAO = [
  { to: '/equipe/financas', label: 'Finanças' },
  { to: '/equipe/pilotos', label: 'Pilotos e contratos' },
  { to: '/equipe/carro', label: 'Carro e componentes' },
  { to: '/equipe/projetos', label: 'Projetos (P&D)' },
  { to: '/equipe/estruturas', label: 'Instalações' },
  { to: '/noticias', label: 'Notícias' },
] as const

/**
 * País (nome pt-BR do catálogo de circuitos) → código ISO para a bandeira.
 * País fora do mapa: mostra só o nome — nunca uma bandeira errada.
 */
const ISO_DO_PAIS: Record<string, string> = {
  'áfrica do sul': 'ZA',
  alemanha: 'DE',
  argentina: 'AR',
  áustria: 'AT',
  azerbaijão: 'AZ',
  bélgica: 'BE',
  brasil: 'BR',
  canadá: 'CA',
  catar: 'QA',
  china: 'CN',
  'coreia do sul': 'KR',
  'emirados árabes unidos': 'AE',
  'abu dhabi': 'AE',
  espanha: 'ES',
  'estados unidos': 'US',
  frança: 'FR',
  hungria: 'HU',
  índia: 'IN',
  itália: 'IT',
  japão: 'JP',
  marruecos: 'MA',
  marrocos: 'MA',
  méxico: 'MX',
  mônaco: 'MC',
  'países baixos': 'NL',
  holanda: 'NL',
  portugal: 'PT',
  'reino unido': 'GB',
  rússia: 'RU',
  singapura: 'SG',
  suíça: 'CH',
  suécia: 'SE',
  turquia: 'TR',
}

/** Datas curtas do jogo ("06 MAI 2026", "QUI 07 MAI") — UTC por partes. */
const DIAS_CURTOS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB']
const MESES_CURTOS = [
  'JAN',
  'FEV',
  'MAR',
  'ABR',
  'MAI',
  'JUN',
  'JUL',
  'AGO',
  'SET',
  'OUT',
  'NOV',
  'DEZ',
]

function dataGrande(iso: string): string {
  const p = iso.split('-')
  if (p.length !== 3) return iso || '—'
  return `${p[2]} ${MESES_CURTOS[Number(p[1]) - 1] ?? '?'} ${p[0]}`
}

function dataCurtaComDia(iso: string): string {
  const p = iso.split('-')
  if (p.length !== 3) return iso
  const d = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2])))
  if (Number.isNaN(d.getTime())) return iso
  return `${DIAS_CURTOS[d.getUTCDay()]} ${p[2]} ${MESES_CURTOS[Number(p[1]) - 1] ?? '?'}`
}

/** "US$ 295,6 mi" — resumo para o indicador; o valor integral vai no tooltip. */
function formatarDinheiroCurto(v: number): string {
  const abs = Math.abs(v)
  const sufixado = (n: number, suf: string) =>
    `US$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${suf}`
  if (abs >= 1e9) return sufixado(v / 1e9, 'bi')
  if (abs >= 1e6) return sufixado(v / 1e6, 'mi')
  return `US$ ${Math.round(v).toLocaleString('pt-BR')}`
}

const formatarDinheiroCheio = (v: number) => `US$ ${Math.round(v).toLocaleString('pt-BR')}`

const isEsportivo = (item: AgendaItem) => {
  const tipo = item.meta?.type
  if (tipo === 'GESTAO') return false
  if (tipo === 'ESPORTIVO') return true
  return item.kind === 'GP'
}

export default function CareerCentralPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [state, setState] = useState<CentralState | null>(null)
  const [summary, setSummary] = useState<ManagementSummary | null>(null)
  const [noticias, setNoticias] = useState<
    Array<{ id: string; headline: string; resumo: string; round: number | null }>
  >([])
  const [carregando, setCarregando] = useState(true)
  const [avancando, setAvancando] = useState<AdvanceKind | null>(null)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [filtro, setFiltro] = useState<(typeof FILTROS)[number]['id']>('todos')

  /** Assinatura por VALOR do relógio — comparação por campo exibido (anti-loop). */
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
    const anterior = stateRef.current
    const assinaturaAntes = clockSignature(anterior?.clock ?? null)
    if (opts?.silencioso && next.status === 'ok' && anterior?.status === 'ok') {
      if (clockSignature(next.clock) === assinaturaAntes) return
      setState((p) => (p ? { ...p, clock: next.clock } : next))
    } else {
      setState(next)
    }
    // O evento só AVISA outras telas (cabeçalho etc.) — esta página NÃO escuta
    // o próprio evento: era o loop do recarregamento infinito (CLOCK-REFRESH-02).
    if (next.clock?.gameDateSyncedFromStage) {
      window.dispatchEvent(new CustomEvent('apex:game-clock-updated'))
    }

    if (next.career && !opts?.silencioso) {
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

  // CLOCK-REFRESH-01/02: refetch silencioso só quando a aba VOLTA a ficar
  // visível; nunca escuta 'apex:game-clock-updated' (era o loop).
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

  const agenda = useMemo<AgendaItem[]>(() => {
    if (!clock) return []
    const todos = clock.agenda || []
    const filtrados =
      filtro === 'todos'
        ? todos
        : todos.filter((i) => (filtro === 'esportivo' ? isEsportivo(i) : !isEsportivo(i)))
    const proximos = filtrados
      .filter((i) => i.date >= clock.gameDate)
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
    // COMP-5: só os 5 compromissos mais próximos, qualquer que seja o tipo.
    const lista = proximos.length > 0 ? proximos : filtrados.slice(-1)
    return lista.slice(0, 5)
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

  /** Contagem regressiva pela DATA DO JOGO (nunca pela data do aparelho). */
  const contagem = useMemo(() => {
    if (!clock || proxGp?.info.status !== 'ok' || !proxGp.info.date) return null
    const pA = clock.gameDate.split('-')
    const pB = proxGp.info.date.split('-')
    if (pA.length !== 3 || pB.length !== 3) return null
    const diffDias = Math.round(
      (Date.UTC(Number(pB[0]), Number(pB[1]) - 1, Number(pB[2])) -
        Date.UTC(Number(pA[0]), Number(pA[1]) - 1, Number(pA[2]))) /
        86400000,
    )
    if (Number.isNaN(diffDias)) return null
    if (diffDias < 0) return { rotulo: 'GP já disputado', ehHoje: false }
    if (diffDias === 0) return { rotulo: 'É hoje', ehHoje: true }
    if (diffDias === 1) return { rotulo: 'Amanhã', ehHoje: false }
    return { rotulo: `Faltam ${diffDias} dias`, ehHoje: false }
  }, [clock, proxGp])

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

  // ---------------------------------------------------------------- linha 1
  const rota = location.pathname
  const navAtiva = (prefixo: string, exata = false) =>
    exata ? rota === prefixo : rota === prefixo || rota.startsWith(prefixo + '/')

  const manager = (pb.authStore.model as { name?: string; email?: string } | null) || null
  const managerNome = manager?.name?.trim() || 'Manager'
  const managerIniciais = managerNome
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')

  // ---------------------------------------------------------------- linha 2
  const etapaAtual = clock.stageIndex >= 0 ? clock.stageIndex + 1 : null
  const etapaTotal = clock.stageTotal > 0 ? clock.stageTotal : null

  // ---------------------------------------------------------------- linha 3
  const gpOk = proxGp?.info.status === 'ok'
  const gpInfo = proxGp?.info
  const paisIso = gpInfo ? ISO_DO_PAIS[gpInfo.country.trim().toLowerCase()] || '' : ''
  const entrarFdsPara = clock.blocked
    ? clock.blockedRoute || '/temporada'
    : clock.eventId
      ? `/temporada/fim-de-semana/${clock.eventId}`
      : '/temporada'
  const entrarFdsRotulo = clock.blocked
    ? 'Resolver pendência'
    : clock.phase === 'WEEKEND'
      ? 'Continuar fim de semana'
      : 'Entrar no fim de semana'

  // ---------------------------------------------------------------- linha 4
  const caixa = summary?.cash ?? null
  const caixaNivel =
    caixa == null ? '' : caixa < 0 ? ' is-danger' : caixa < 10_000_000 ? ' is-warn' : ''
  const emRisco = summary?.carsAtRisk ?? null
  const riscoNivel =
    emRisco == null ? '' : emRisco > 4 ? ' is-danger' : emRisco > 0 ? ' is-warn' : ''

  return (
    <div className="apxcc-page">
      {/* ============ LINHA 1 — cabeçalho de navegação ============ */}
      <header className="apxcc-topnav">
        <Link
          className="apxcc-topnav-logo"
          to="/central-carreira"
          aria-label="APEX — Central de Carreira"
        >
          <img src={brandAsset('marca-logo')} alt="APEX GP Manager" width={110} height={36} />
        </Link>
        <nav className="apxcc-topnav-nav" aria-label="Navegação principal">
          <Link className="apxcc-nav-link is-active" to="/central-carreira" aria-current="page">
            Central
          </Link>
          <Link
            className={`apxcc-nav-link${navAtiva('/equipe') && !navAtiva('/equipe', true) ? ' is-active' : ''}`}
            to="/equipe"
          >
            Minha equipe
          </Link>
          <Link
            className={`apxcc-nav-link${navAtiva('/temporada') ? ' is-active' : ''}`}
            to="/temporada"
          >
            Temporada
          </Link>
          <details className="apxcc-nav-drop">
            <summary>Gestão</summary>
            <div className="apxcc-nav-menu">
              {NAV_GESTAO.map((it) => (
                <Link key={it.to} to={it.to} className="apxcc-nav-menu-item">
                  {it.label}
                </Link>
              ))}
            </div>
          </details>
        </nav>
        <div className="apxcc-topnav-perfil" title={managerNome}>
          <span className="apxcc-perfil-avatar" aria-hidden="true">
            {managerIniciais || 'M'}
          </span>
          <span className="apxcc-perfil-nome">{managerNome}</span>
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

      {/* ============ LINHA 2 — identificação da carreira + data ============ */}
      <section className="apxcc-id" aria-label="Identificação da carreira">
        <div className="apxcc-id-left">
          <img
            className="apxcc-emblem"
            src={resolveTeamEmblem(career.managed_team_id)}
            alt={`Emblema da equipe ${managedTeamLabel(career)}`}
            width={56}
            height={56}
          />
          <span className="apxcc-id-slash" aria-hidden="true" />
          <div>
            <h1 className="apxcc-id-title">Central de Carreira</h1>
            <p className="apxcc-id-sub">
              {managedTeamLabel(career)} · Temporada {clock.seasonYear}
              {clock.totalRounds > 0 ? ` · Rodada ${clock.currentRound}/${clock.totalRounds}` : ''}
              {etapaAtual && etapaTotal ? ` · Etapa ${etapaAtual}/${etapaTotal}` : ''}
            </p>
          </div>
        </div>
        <div className="apxcc-id-right">
          <div className="apxcc-id-date">
            <strong className="apxcc-date-big">{dataGrande(clock.gameDate)}</strong>
            <span className="apxcc-date-week">{gameWeekday(clock.gameDate)}</span>
          </div>
          <span className="apxcc-phase-chip">{phaseLabel(clock.phase)}</span>
        </div>
      </section>

      {/* ============ LINHA 3 — GP dominante + programação ============ */}
      <div className="apxcc-hero">
        <section className="apxcc-card apxcc-gp" aria-labelledby="cc-gp">
          {gpOk && gpInfo?.photo ? (
            <img
              className="apxcc-gp-photo"
              src={gpInfo.photo}
              alt={`Vista do circuito do ${gpInfo.name}`}
              loading="lazy"
            />
          ) : (
            <div className="apxcc-gp-photo-ph" aria-hidden="true" />
          )}
          <div className="apxcc-gp-shade" aria-hidden="true" />
          <div className="apxcc-gp-body">
            <p className="apxcc-gp-eyebrow">
              Próximo Grande Prêmio{gpInfo?.round ? ` · Rodada ${gpInfo.round}` : ''}
            </p>
            <h2 className="apxcc-gp-name" id="cc-gp">
              {gpOk && gpInfo?.name ? (
                <>
                  {paisIso ? (
                    <CountryFlag codigo={paisIso} width={34} className="apxcc-gp-flag" />
                  ) : null}
                  {gpInfo.name}
                </>
              ) : (
                'Próximo GP indisponível'
              )}
            </h2>
            {gpOk ? (
              <>
                <p className="apxcc-gp-meta">
                  <span>{formatGameDate(gpInfo!.date)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{gpInfo!.format === 'SPRINT' ? 'GP com Sprint' : 'GP convencional'}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {gpInfo!.laps != null ? `${gpInfo!.laps} voltas` : 'Voltas a confirmar'}
                  </span>
                  {gpInfo!.km != null ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{gpInfo!.km} km</span>
                    </>
                  ) : null}
                </p>
                {contagem ? (
                  <p className={`apxcc-count${contagem.ehHoje ? ' is-today' : ''}`}>
                    <span className="apxcc-slash" aria-hidden="true" />
                    {contagem.rotulo} para a corrida
                  </p>
                ) : null}
                <p className="apxcc-gp-status">
                  {clock.nextStageLabel
                    ? `Status do fim de semana: ${clock.nextStageLabel}`
                    : phaseLabel(clock.phase)}
                </p>
                <div className="apxcc-gp-actions">
                  <Link className="apxcc-btn apxcc-btn--primary" to={entrarFdsPara}>
                    {entrarFdsRotulo} <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                  <Link className="apxcc-btn" to="/equipe/pneus">
                    <CircleDot size={14} aria-hidden="true" /> Engenharia de pneus
                  </Link>
                </div>
              </>
            ) : (
              <p className="apxcc-gp-status">
                {proxGp?.info.motivo || 'Nenhum GP futuro na agenda.'}
              </p>
            )}
          </div>
        </section>

        <aside className="apxcc-card apxcc-weekend" aria-label="Programação do fim de semana">
          <div className="apxcc-sec-head">
            <span className="apxcc-slash" aria-hidden="true" />
            <h2 className="apxcc-sec-title">Programação do fim de semana</h2>
          </div>
          {(clock.weekendPlan || []).length > 0 ? (
            <div className="apxcc-wk-list">
              {clock.weekendPlan!.map((dia) => (
                <div key={dia.date} className={`apxcc-wk-day${dia.isCurrent ? ' is-current' : ''}`}>
                  <span className="apxcc-wk-chip">{dataCurtaComDia(dia.date)}</span>
                  <span className="apxcc-wk-label">
                    {dia.label || dia.stages.join(' · ') || 'Sem sessão programada'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="apxcc-muted">
              Sem programação publicada para este fim de semana — o formato é definido pelo
              calendário da temporada.
            </p>
          )}
          <div className="apxcc-wk-actions">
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
              Ir ao próximo evento
            </button>
          </div>
        </aside>
      </div>

      {/* ============ LINHA 4 — indicadores estratégicos ============ */}
      <section className="apxcc-kpis" aria-label="Indicadores estratégicos">
        <a
          className="apxcc-card apxcc-kpi"
          href="/equipe/financas"
          title={caixa != null ? formatarDinheiroCheio(caixa) : 'Valor indisponível'}
        >
          <span className="apxcc-kpi-icon" aria-hidden="true">
            <Coins size={20} />
          </span>
          <div>
            <p className="apxcc-kpi-label">Caixa</p>
            <p className={`apxcc-kpi-value${caixaNivel}`}>
              {caixa != null ? formatarDinheiroCurto(caixa) : 'Indisponível'}
            </p>
            <p className="apxcc-kpi-hint">Saldo disponível da equipe</p>
          </div>
        </a>
        <a
          className="apxcc-card apxcc-kpi"
          href="/temporada"
          title="Pontos no Mundial de Construtores"
        >
          <span className="apxcc-kpi-icon" aria-hidden="true">
            <Flag size={20} />
          </span>
          <div>
            <p className="apxcc-kpi-label">Pontos</p>
            <p className="apxcc-kpi-value">
              {typeof summary?.points === 'number' ? summary.points : 'Indisponível'}
            </p>
            <p className="apxcc-kpi-hint">Mundial de Construtores</p>
          </div>
        </a>
        <a
          className="apxcc-card apxcc-kpi"
          href="/equipe/carro"
          title={
            emRisco != null
              ? `${emRisco} componente(s) com desgaste abaixo do limite seguro`
              : 'Valor indisponível'
          }
        >
          <span className="apxcc-kpi-icon" aria-hidden="true">
            <Wrench size={20} />
          </span>
          <div>
            <p className="apxcc-kpi-label">Peças em risco</p>
            <p className={`apxcc-kpi-value${riscoNivel}`}>
              {emRisco != null ? emRisco : 'Indisponível'}
            </p>
            <p className="apxcc-kpi-hint">Componentes abaixo de 40% de condição</p>
          </div>
        </a>
        <a
          className="apxcc-card apxcc-kpi"
          href="/equipe/projetos"
          title={
            typeof summary?.rdActive === 'number'
              ? `${summary.rdActive} projeto(s) de pesquisa em andamento — ao concluir, ficam prontos para instalar no carro`
              : 'Valor indisponível'
          }
        >
          <span className="apxcc-kpi-icon" aria-hidden="true">
            <FlaskConical size={20} />
          </span>
          <div>
            <p className="apxcc-kpi-label">Pesquisa e desenvolvimento</p>
            <p className="apxcc-kpi-value">
              {typeof summary?.rdActive === 'number' ? summary.rdActive : 'Indisponível'}
            </p>
            <p className="apxcc-kpi-hint">Projetos em andamento agora</p>
          </div>
        </a>
      </section>

      {/* ============ Regiões existentes (Fatia 3 as redesenha) ============ */}
      <div className="apxcc-low">
        {/* Agenda */}
        <section className="apxcc-card apxcc-low-agenda" aria-labelledby="cc-agenda">
          <div className="apxcc-sec-head">
            <span className="apxcc-slash" aria-hidden="true" />
            <h2 className="apxcc-sec-title" id="cc-agenda">
              Próximos compromissos
            </h2>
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
                <div>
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

        {/* Resumo de gestão */}
        <section className="apxcc-card apxcc-low-resumo" aria-labelledby="cc-su">
          <div className="apxcc-sec-head">
            <span className="apxcc-slash" aria-hidden="true" />
            <h2 className="apxcc-sec-title" id="cc-su">
              Resumo da equipe
            </h2>
            <Gauge size={16} aria-hidden="true" />
          </div>
          {!summary ? (
            <p className="apxcc-muted">Resumo indisponível no momento.</p>
          ) : (
            <div className="apxcc-sum-grid">
              {summary.drivers.map((d) => (
                <div key={d.id} className="apxcc-sum-item">
                  <span>{d.name}</span>
                  <span className="apxcc-muted">
                    {d.role}
                    {d.endSeason ? ` · até ${d.endSeason}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="apxcc-row apxcc-row--start">
            <Link className="apxcc-btn" to="/equipe/financas">
              Finanças
            </Link>
            <Link className="apxcc-btn" to="/equipe/carro">
              Carro
            </Link>
            <Link className="apxcc-btn" to="/equipe/estruturas">
              Instalações
            </Link>
          </div>
        </section>

        {/* Notícias (NEWS-CENTRAL-01) */}
        <section className="apxcc-card apxcc-low-news" aria-labelledby="cc-news">
          <div className="apxcc-sec-head">
            <span className="apxcc-slash" aria-hidden="true" />
            <h2 className="apxcc-sec-title" id="cc-news">
              Notícias do paddock
            </h2>
            {noticias.length > 0 ? <span className="apxcc-tag">{noticias.length}</span> : null}
          </div>
          {noticias.length === 0 ? (
            <p className="apxcc-muted">
              Nenhuma notícia publicada nesta temporada. O feed é alimentado pelo que acontece nas
              provas — nada é inventado aqui.
            </p>
          ) : (
            <div className="apxcc-news-list">
              {noticias.map((n) => (
                <article key={n.id} className="apxcc-news-item">
                  <strong className="apxcc-news-title">{n.headline}</strong>
                  {n.resumo ? <p className="apxcc-news-resumo">{n.resumo}</p> : null}
                </article>
              ))}
            </div>
          )}
          <Link className="apxcc-link" to="/noticias">
            Ver todas as notícias <ChevronRight size={13} aria-hidden="true" />
          </Link>
        </section>
      </div>
    </div>
  )
}
