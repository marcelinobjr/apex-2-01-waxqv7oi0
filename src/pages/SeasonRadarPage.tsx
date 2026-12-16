/**
 * APEX-SEASON-RADAR-01 — RADAR DA TEMPORADA (Fase FA: dados reais, só leitura).
 *
 * Página própria em /radar-temporada com as 4 áreas da spec:
 *   A. Preview da temporada
 *   B. Radar de Equipes
 *   C. Radar de Pilotos
 *   D. Evolução da Temporada (curvas projeção vs real)
 * + painel exclusivo da equipe do jogador no topo.
 *
 * FASE FA: a página é ASSÍNCRONA — consome seasonRadarRealDataService
 * (somente leitura; fonte canônica rebuildSeasonStandingsFromOfficialResults /
 * season_events oficializadas + recibos EXECUTED). Estados distintos e
 * separados: LOADING / LOGIN_REQUIRED / NO_DATA / QUERY_ERROR (com retry) /
 * READY_REAL. A fixture 2028 permanece como fallback EXPLICITAMENTE acionado
 * (badge "DADOS DE TESTE" só nesse modo). FASE C: a projeção congelada de
 * pré-temporada vem do serviço (hasFrozenProjections) e é exibida quando
 * existe — sem snapshot, cada lugar mostra "—". GUARD ID→NOME: nenhum nome de
 * piloto é exibido como id interno (catálogo + contracts_ledger).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  Database,
  LogIn,
  Minus,
  RefreshCw,
  Trophy,
  Users,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { useAuth } from '@/contexts/AuthContext'
import pb from '@/lib/pocketbase/client'
import { careerService } from '@/services/career'
import { findCanonicalDriver } from '@/data/game'
import {
  construirMapaNomesDoLedger,
  parseJsonPossivelmenteBytes,
  type CareerLedgerLike,
} from '@/lib/paddockNewsView'
import {
  buildAccumulatedCurves,
  RADAR_METHODOLOGY_VERSION,
  type RadarLightAssessment,
  type RadarSeasonView,
} from '@/services/seasonRadarProjection'
import { buildSeasonRadarFixture2028, RADAR_STATUS_LABEL } from '@/services/seasonRadarFixtures2028'
import {
  loadRealSeasonRadarView,
  type RealRadarLoadResult,
} from '@/services/seasonRadarRealDataService'
import {
  deriveRadarPageStateFromError,
  deriveRadarPageStateFromLoad,
  deriveRadarPageStateFixture,
  RADAR_PAGE_INITIAL_STATE,
  RADAR_PAGE_STATE_TEXT,
  type RadarPageState,
} from '@/services/seasonRadarPageState'
import ProtectedRoute from '@/components/ProtectedRoute'
import {
  RadarEquipesTab,
  RadarPilotosTab,
  RadarResumoTab,
} from '@/components/season/radar/RadarTabPanels'
import '@/components/season/radar/radar-tab-panels.css'

/* ------------------------------------------------------------------ */
/* Semáforo — cor + ícone + texto (acessibilidade)                     */
/* ------------------------------------------------------------------ */

const LIGHT_STYLES: Record<
  RadarLightAssessment['light'],
  { cls: string; icon: React.ReactNode; word: string }
> = {
  VERDE: {
    cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40',
    icon: '●',
    word: 'Verde',
  },
  AMARELO: {
    cls: 'bg-amber-500/15 text-amber-400 border-amber-500/40',
    icon: '▲',
    word: 'Amarelo',
  },
  VERMELHO: {
    cls: 'bg-red-500/15 text-red-400 border-red-500/40',
    icon: '■',
    word: 'Vermelho',
  },
  CINZA: { cls: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/40', icon: '○', word: 'Cinza' },
}

function TrafficLightPill({ a, compact = false }: { a: RadarLightAssessment; compact?: boolean }) {
  const s = LIGHT_STYLES[a.light]
  return (
    <span
      role="status"
      aria-label={a.label}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap',
        s.cls,
      )}
    >
      <span aria-hidden="true">{s.icon}</span>
      <span>{s.word}</span>
      {!compact && a.realizationPct !== null && (
        <span className="font-mono opacity-80">{Math.round(a.realizationPct)}%</span>
      )}
      {!compact && a.preliminary === 'PRELIMINAR' && (
        <span className="opacity-60 normal-case">(preliminar)</span>
      )}
    </span>
  )
}

const TREND_META = {
  SUBINDO: { icon: ArrowUp, cls: 'text-emerald-400', word: 'Em alta' },
  CAINDO: { icon: ArrowDown, cls: 'text-red-400', word: 'Em queda' },
  ESTAVEL: { icon: Minus, cls: 'text-zinc-400', word: 'Estável' },
  SEM_DADOS: { icon: Minus, cls: 'text-zinc-600', word: 'Sem dados' },
} as const

function TrendBadge({ trend }: { trend: 'SUBINDO' | 'ESTAVEL' | 'CAINDO' | 'SEM_DADOS' }) {
  const m = TREND_META[trend]
  const Icon = m.icon
  return (
    <span
      className={cn('inline-flex items-center gap-1 text-xs font-medium', m.cls)}
      title={`Tendência últimas 5 etapas: ${m.word}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {m.word}
    </span>
  )
}

/* ------------------------------------------------------------------ */
/* Estados da página (loading / login / sem dados / erro)              */
/* ------------------------------------------------------------------ */

function RadarStatusScreen({
  icon,
  title,
  message,
  tone,
  action,
}: {
  icon: React.ReactNode
  title: string
  message: string
  tone: 'neutral' | 'amber' | 'red'
  action?: React.ReactNode
}) {
  const toneCls =
    tone === 'red'
      ? 'border-red-500/30 bg-red-500/5 text-red-400'
      : tone === 'amber'
        ? 'border-amber-500/30 bg-amber-500/5 text-amber-400'
        : 'border-zinc-700/60 bg-zinc-900/60 text-zinc-400'
  return (
    <Card className={cn('border bg-zinc-950/40', toneCls)}>
      <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
        <div className="text-4xl" aria-hidden="true">
          {icon}
        </div>
        <h2 className="text-lg font-black uppercase tracking-wide text-white">{title}</h2>
        <p className="max-w-md text-sm leading-relaxed">{message}</p>
        {action}
      </CardContent>
    </Card>
  )
}

function LoginRequiredState({ onLogin }: { onLogin: () => void }) {
  return (
    <RadarStatusScreen
      icon={<LogIn className="h-10 w-10" aria-hidden="true" />}
      title="Faça login"
      message={RADAR_PAGE_STATE_TEXT.LOGIN_REQUIRED}
      tone="neutral"
      action={
        <Button onClick={onLogin} className="bg-red-600 hover:bg-red-500 text-white">
          Ir para o login
        </Button>
      }
    />
  )
}

function NoDataState() {
  return (
    <RadarStatusScreen
      icon={<Database className="h-10 w-10" aria-hidden="true" />}
      title="Sem dados"
      message={RADAR_PAGE_STATE_TEXT.NO_DATA}
      tone="amber"
    />
  )
}

function QueryErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <RadarStatusScreen
      icon={<AlertTriangle className="h-10 w-10" aria-hidden="true" />}
      title="Erro de consulta"
      message={message || RADAR_PAGE_STATE_TEXT.QUERY_ERROR}
      tone="red"
      action={
        <Button
          variant="outline"
          onClick={onRetry}
          className="border-red-500/50 bg-transparent text-red-300 hover:bg-red-500/10 hover:text-red-200"
        >
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
          Tentar novamente
        </Button>
      }
    />
  )
}

function LoadingState({ message }: { message: string }) {
  return (
    <Card className="border-zinc-800 bg-zinc-900/60">
      <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
        <RefreshCw className="h-8 w-8 animate-spin text-zinc-400" aria-hidden="true" />
        <p className="text-sm text-zinc-400" role="status">
          {message}
        </p>
      </CardContent>
    </Card>
  )
}

/* UX-08C.1: o antigo PreviewSection foi substituído pelo RadarResumoTab
   (radar/RadarTabPanels.tsx, aba Resumo com classes rdx-*). */

/* ------------------------------------------------------------------ */
/* Área D — Evolução (curvas projeção vs real)                         */
/* ------------------------------------------------------------------ */

function EvolutionSection({
  view,
  nome,
}: {
  view: RadarSeasonView
  nome: (valor: string | undefined | null) => string
}) {
  const [scope, setScope] = useState<'TEMPORADA' | 'EQUIPE' | 'PILOTO'>('TEMPORADA')
  const teamOptions = view.teams.map((t) => t.team)
  const driverOptions = view.drivers.map((d) => d.driver)

  const [teamId, setTeamId] = useState(view.playerTeamId)
  const [driverId, setDriverId] = useState(
    driverOptions.find((d) => d.initialTeamId === view.playerTeamId)?.id ??
      driverOptions[0]?.id ??
      '',
  )

  const chart = useMemo(() => {
    type Pt = { round: number; expectedCum: number; actualCum: number | null }
    const roundMap = new Map<number, Pt>()
    if (scope === 'TEMPORADA') {
      for (const t of view.teams) {
        for (const c of buildAccumulatedCurves(t.series)) {
          const cur = roundMap.get(c.round) ?? { round: c.round, expectedCum: 0, actualCum: 0 }
          cur.expectedCum += c.expectedCum
          if (c.actualCum !== null) cur.actualCum = (cur.actualCum ?? 0) + c.actualCum
          roundMap.set(c.round, cur)
        }
      }
    } else {
      const series =
        scope === 'EQUIPE'
          ? (view.teams.find((t) => t.team.id === teamId)?.series ?? [])
          : (view.drivers.find((d) => d.driver.id === driverId)?.series ?? [])
      for (const c of buildAccumulatedCurves(series)) {
        roundMap.set(c.round, {
          round: c.round,
          expectedCum: c.expectedCum,
          actualCum: c.actualCum,
        })
      }
    }
    return [...roundMap.values()].sort((a, b) => a.round - b.round)
  }, [scope, teamId, driverId, view])
  if (chart.length === 0) {
    return <p className="text-sm text-zinc-500">Sem rodadas com projeção para exibir.</p>
  }

  const maxVal = Math.max(...chart.map((c) => Math.max(c.expectedCum, c.actualCum ?? 0)), 1)
  const W = 100
  const H = 40

  const pathFor = (
    pick: (c: { round: number; expectedCum: number; actualCum: number | null }) => number | null,
  ) => {
    const pts = chart
      .map((c, i) => {
        const v = pick(c)
        if (v === null) return null
        const x = (i / Math.max(1, chart.length - 1)) * W
        const y = H - (v / maxVal) * H
        return `${x.toFixed(2)},${y.toFixed(2)}`
      })
      .filter(Boolean) as string[]
    return pts.length > 1 ? `M${pts.join(' L')}` : null
  }

  const projPath = pathFor((c) => c.expectedCum)
  const realPath = pathFor((c) => c.actualCum)
  const lastActual = [...chart].reverse().find((c) => c.actualCum !== null)?.actualCum ?? 0
  const lastProj = chart[chart.length - 1]?.expectedCum ?? 0

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Select value={scope} onValueChange={(v) => setScope(v as typeof scope)}>
          <SelectTrigger className="w-[170px] bg-zinc-900 border-zinc-700">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="TEMPORADA">Temporada inteira</SelectItem>
            <SelectItem value="EQUIPE">Por equipe</SelectItem>
            <SelectItem value="PILOTO">Por piloto</SelectItem>
          </SelectContent>
        </Select>
        {scope === 'EQUIPE' && (
          <Select value={teamId} onValueChange={setTeamId}>
            <SelectTrigger className="w-[210px] bg-zinc-900 border-zinc-700">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {teamOptions.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {scope === 'PILOTO' && (
          <Select value={driverId} onValueChange={setDriverId}>
            <SelectTrigger className="w-[210px] bg-zinc-900 border-zinc-700">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {driverOptions.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {nome(d.name)} · {d.initialTeamName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      <Card className="bg-zinc-900/60 border-zinc-800">
        <CardContent className="pt-6">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-64 w-full"
            preserveAspectRatio="none"
            role="img"
            aria-label="Curvas de projeção acumulada vs real acumulada"
          >
            {[0.25, 0.5, 0.75].map((f) => (
              <line
                key={f}
                x1="0"
                x2={W}
                y1={H * f}
                y2={H * f}
                stroke="#3f3f46"
                strokeWidth="0.15"
              />
            ))}
            {projPath && (
              <path
                d={projPath}
                fill="none"
                stroke="#a1a1aa"
                strokeDasharray="1.5,1"
                vectorEffect="non-scaling-stroke"
                strokeWidth={2}
              />
            )}
            {realPath && (
              <path
                d={realPath}
                fill="none"
                stroke="#e11d48"
                vectorEffect="non-scaling-stroke"
                strokeWidth={2.5}
              />
            )}
          </svg>
          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
            <span className="flex items-center gap-1.5 text-zinc-400">
              <span className="inline-block h-0.5 w-6 border-t-2 border-dashed border-zinc-400" />{' '}
              Projeção acumulada
            </span>
            <span className="flex items-center gap-1.5 text-red-400">
              <span className="inline-block h-0.5 w-6 bg-red-500" /> Real acumulado
            </span>
            <span className="ml-auto text-zinc-500">
              Real {lastActual} pts · Projeção {Math.round(lastProj)} pts
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Painel da equipe do jogador                                         */
/* ------------------------------------------------------------------ */

function PlayerTeamPanel({
  view,
  nome,
}: {
  view: RadarSeasonView
  nome: (valor: string | undefined | null) => string
}) {
  const row = view.teams.find((t) => t.team.isPlayerTeam)
  if (!row) return null
  const drivers = view.drivers.filter((d) => d.driver.initialTeamId === row.team.id)
  const deviation = row.actualPoints - row.expectedPointsToScoredRounds
  const factor =
    deviation >= 0
      ? { text: 'Fator positivo comprovado: realização acima do previsto', cls: 'text-emerald-400' }
      : { text: 'Fator negativo comprovado: realização abaixo do previsto', cls: 'text-red-400' }

  return (
    <Card className="border-red-900/50 bg-gradient-to-br from-zinc-900 via-zinc-900/80 to-red-950/30">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base font-black uppercase tracking-wide text-white">
            <span
              className="inline-block h-4 w-4 rounded-sm"
              style={{ backgroundColor: row.team.color }}
              aria-hidden="true"
            />
            Minha Equipe · {row.team.name}
          </CardTitle>
          <TrafficLightPill a={row.assessment} />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <p className="text-[11px] uppercase text-zinc-500">Projetada</p>
            <p className="text-xl font-black text-white">{row.team.projectedPosition}º</p>
          </div>
          <div>
            <p className="text-[11px] uppercase text-zinc-500">Atual</p>
            <p className="text-xl font-black text-white">{row.actualPosition}º</p>
          </div>
          <div>
            <p className="text-[11px] uppercase text-zinc-500">Pontos esperados</p>
            <p className="text-xl font-black text-zinc-300">{row.expectedPointsToScoredRounds}</p>
          </div>
          <div>
            <p className="text-[11px] uppercase text-zinc-500">Pontos reais</p>
            <p className="text-xl font-black text-white">{row.actualPoints}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <TrendBadge trend={row.trend} />
          <span className={cn('text-xs font-medium', factor.cls)}>{factor.text}</span>
        </div>
        {drivers.length > 0 && (
          <div className="space-y-2 border-t border-zinc-800 pt-3">
            <p className="text-[11px] uppercase text-zinc-500 flex items-center gap-1">
              <Users className="h-3 w-3" /> Pilotos
            </p>
            {drivers.map((d) => (
              <div key={d.driver.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold text-zinc-100">{nome(d.driver.name)}</span>
                <span className="text-zinc-500">
                  {d.actualPoints} pts (esp. {d.expectedPointsToScoredRounds})
                </span>
                <TrendBadge trend={d.trend} />
                <TrafficLightPill a={d.assessment} compact />
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

/* ------------------------------------------------------------------ */
/* Página                                                              */
/* ------------------------------------------------------------------ */

export function SeasonRadarPage() {
  const { user } = useAuth()
  // RADAR-EXIT-01: saída da página — destino canônico /temporada (a entrada
  // canônica pelo menu do layout também leva à raiz da Temporada).
  const navigate = useNavigate()
  const [state, setState] = useState<RadarPageState>(deriveRadarPageStateFromLoad(null))
  const [fixtureView] = useState(() => buildSeasonRadarFixture2028())
  // Fallback de fixture NUNCA automático: só o botão do usuário ativa.
  const [showFixture, setShowFixture] = useState(false)

  // FASE C / GUARD ID→NOME (padrão PaddockNewsPage, DRIVER-NAME-03): o ledger
  // da carreira (`career_state.contracts_ledger`) nomeia ids que o catálogo não
  // resolve (novatos gerados `gen_*`). Só para EXIBIÇÃO — nada grava. Falha
  // aqui é inofensiva: o pior caso é o "—" no lugar do nome.
  const [ledgerCarregado, setLedgerCarregado] = useState<CareerLedgerLike | null>(null)

  useEffect(() => {
    let ativo = true
    async function carregarLedger() {
      try {
        const car = await careerService.getActiveCareer()
        if (!car || !ativo) return
        const st = await pb
          .collection('career_state')
          .getFirstListItem<{ contracts_ledger?: unknown }>(`career_id = "${car.id}"`)
        if (!ativo) return
        // contracts_ledger pode chegar como objeto, string JSON ou bytes
        // (NEWS-BYTES-01) — parseJsonPossivelmenteBytes normaliza as três formas.
        setLedgerCarregado(parseJsonPossivelmenteBytes<CareerLedgerLike>(st?.contracts_ledger))
      } catch {
        // Falha inofensiva: sem ledger, o mapa fica vazio e o guard evita id cru.
      }
    }
    void carregarLedger()
    return () => {
      ativo = false
    }
  }, [])

  // Mapa id→nome a partir do ledger (mesma construção da PaddockNewsPage).
  const mapaNomesLedger = useMemo(() => {
    const mapa = new Map<string, string>()
    construirMapaNomesDoLedger(ledgerCarregado, mapa)
    return mapa
  }, [ledgerCarregado])

  /**
   * FASE C / GUARD ID→NOME: resolve SEMPRE para nome de piloto, nunca id interno.
   * 1. catálogo canônico (findCanonicalDriver aceita pil_/driver_/gen_);
   * 2. ledger da carreira (contracts_ledger);
   * 3. devolve o próprio valor APENAS se não parecer id — id não resolvido
   *    vira "—", nunca é exibido cru (decisão permanente do dono).
   */
  const nome = useCallback(
    (valor: string | undefined | null): string => {
      const v = String(valor ?? '').trim()
      if (!v) return ''
      const catalogo = findCanonicalDriver(v)
      if (catalogo?.nome) return catalogo.nome
      const doLedger = mapaNomesLedger.get(v)
      if (doLedger) return doLedger
      const pareceId = /^(pil_|driver_|gen_)\d/
      return pareceId.test(v) ? '—' : v
    },
    [mapaNomesLedger],
  )

  const loadReal = useCallback(async () => {
    setState(deriveRadarPageStateFromLoad(null)) // LOADING
    try {
      const result: RealRadarLoadResult = await loadRealSeasonRadarView()
      setState(deriveRadarPageStateFromLoad(result))
    } catch (err) {
      setState(deriveRadarPageStateFromError(err))
    }
  }, [])

  useEffect(() => {
    if (!user) {
      // Sem sessão: estado "faça login" (não fixture, não dados de teste).
      setState({
        ...RADAR_PAGE_INITIAL_STATE,
        status: 'LOGIN_REQUIRED',
        message: RADAR_PAGE_STATE_TEXT.LOGIN_REQUIRED,
      })
      return
    }
    void loadReal()
  }, [user, loadReal])

  // Estado efetivo: fixture somente quando o usuário pediu o fallback.
  const effectiveState = showFixture ? deriveRadarPageStateFixture(fixtureView) : state
  const view = effectiveState.view
  const usingFixture = effectiveState.status === 'FIXTURE_FALLBACK'
  // etapasOficiais = rodadas oficiais pontuáveis (ledger real), não o total do
  // calendário — controla a comparação expectativa vs resultado nas tabelas rdx.
  const etapasOficiais =
    effectiveState.officialRoundsScored ??
    (effectiveState.status === 'FIXTURE_FALLBACK' ? (view?.meta.officialRoundsScored ?? 0) : 0)
  // NÃO AVALIÁVEL: logado com temporada, mas nenhuma rodada oficial pontuável
  // (semáforo CINZA) — estado distinto visível, contrato RadarSeasonView intacto.
  const notAssessable =
    effectiveState.status === 'READY_REAL' && (effectiveState.officialRoundsScored ?? 0) === 0

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-zinc-950 text-zinc-100">
        {/* RADAR-EXIT-01 — saída permanente: a página é isolada do layout (sem
            navbar), então o "← Voltar" fica fixo no topo, sempre visível e
            acima de qualquer conteúdo (z-50), em desktop e mobile (~390px). */}
        <header
          data-testid="radar-exit-header"
          className="sticky top-0 z-50 border-b border-zinc-800 bg-zinc-950/95 backdrop-blur supports-[backdrop-filter]:bg-zinc-950/80"
        >
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="radar-exit-back"
              onClick={() => navigate('/temporada')}
              className="shrink-0 border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800 hover:text-white"
            >
              <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Voltar
            </Button>
            <span className="truncate text-xs font-bold uppercase tracking-[0.25em] text-red-500">
              Radar da Temporada
            </span>
          </div>
        </header>
        <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
          {/* Cabeçalho */}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.3em] text-red-500">Temporada</p>
              <h1 className="text-3xl font-black uppercase tracking-tight text-white">
                Radar da <span className="text-red-500">Temporada</span>
              </h1>
              <p className="mt-1 text-sm text-zinc-500">
                Expectativas antes do início e acompanhamento corrida a corrida — projeção vs real.
              </p>
            </div>
            {usingFixture ? (
              <Badge
                variant="outline"
                className="border-amber-500/60 bg-amber-500/10 text-amber-400 uppercase"
                data-testid="radar-badge-fixture"
              >
                <AlertTriangle className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                Dados de teste — fixture 2028 ({RADAR_METHODOLOGY_VERSION})
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="border-emerald-500/60 bg-emerald-500/10 text-emerald-400 uppercase"
                data-testid="radar-badge-real"
              >
                <Database className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                {effectiveState.seasonYear !== null
                  ? `Temporada ${effectiveState.seasonYear} — dados reais (${RADAR_METHODOLOGY_VERSION})`
                  : `Dados reais da carreira (${RADAR_METHODOLOGY_VERSION})`}
              </Badge>
            )}
          </div>

          {/* Estados de página (cada um com a sua mensagem, sem crash) */}
          {effectiveState.status === 'LOADING' && (
            <LoadingState message={RADAR_PAGE_STATE_TEXT.LOADING} />
          )}
          {effectiveState.status === 'LOGIN_REQUIRED' && (
            <LoginRequiredState onLogin={() => (window.location.href = '/login')} />
          )}
          {effectiveState.status === 'NO_DATA' && <NoDataState />}
          {effectiveState.status === 'QUERY_ERROR' && (
            <QueryErrorState
              message={effectiveState.message ?? ''}
              onRetry={() => void loadReal()}
            />
          )}

          {view && (
            <>
              {usingFixture && (
                <p className="rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-300/90">
                  Você está vendo a <strong>fixture determinística de teste (2028)</strong> — nenhum
                  dado real da carreira está sendo exibido neste modo.
                </p>
              )}
              {effectiveState.status === 'READY_REAL' && (
                <p className="rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-300/90">
                  Exibindo os dados REAIS da carreira
                  {effectiveState.careerName ? ` "${effectiveState.careerName}"` : ''} (somente
                  leitura) — Temporada {effectiveState.seasonYear ?? '—'},{' '}
                  {effectiveState.officialRoundsScored ?? 0} rodada(s) oficial(is) pontuável(is).{' '}
                  {effectiveState.hasFrozenProjections
                    ? 'Projeção congelada (Fase C) incluída — nada recalculado.'
                    : '—'}
                </p>
              )}
              {notAssessable && (
                <p className="rounded-md border border-zinc-600/40 bg-zinc-800/40 px-3 py-2 text-xs text-zinc-300">
                  <strong>NÃO AVALIÁVEL</strong> — nenhuma rodada oficial pontuável encontrada na
                  temporada desta carreira: os semáforos permanecem cinzas até a primeira rodada
                  oficial (critério de realização vs expectativa).
                </p>
              )}

              {/* UX-08C.1 — painéis rebranding (RadarTabPanels, classes rdx-*).
                  etapasOficiais vem do ledger de resultados oficiais (rodadas
                  pontuáveis), NÃO do total de etapas do calendário. */}
              <PlayerTeamPanel view={view} nome={nome} />

              <Tabs defaultValue="resumo" className="space-y-4">
                <TabsList className="bg-zinc-900 border border-zinc-800 flex-wrap h-auto">
                  <TabsTrigger value="resumo">Resumo</TabsTrigger>
                  <TabsTrigger value="equipes">Equipes</TabsTrigger>
                  <TabsTrigger value="pilotos">Pilotos</TabsTrigger>
                  <TabsTrigger value="evolucao">Evolução</TabsTrigger>
                </TabsList>

                <TabsContent value="resumo" className="mt-4">
                  <RadarResumoTab view={view} nome={nome} />
                </TabsContent>

                <TabsContent value="equipes" className="mt-4">
                  <RadarEquipesTab view={view} etapasOficiais={etapasOficiais} />
                </TabsContent>

                <TabsContent value="pilotos" className="mt-4">
                  <RadarPilotosTab view={view} nome={nome} etapasOficiais={etapasOficiais} />
                </TabsContent>

                <TabsContent value="evolucao" className="mt-4">
                  <EvolutionSection view={view} nome={nome} />
                </TabsContent>
              </Tabs>
            </>
          )}

          {/* Fallback de fixture: sempre uma decisão explícita do usuário —
              nunca automático/silencioso, mantém o badge "DADOS DE TESTE". */}
          <div className="flex flex-wrap items-center gap-3 border-t border-zinc-800 pt-4">
            {showFixture ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowFixture(false)}
                  className="border-amber-500/60 bg-transparent text-amber-300 hover:bg-amber-500/10"
                >
                  Voltar aos dados reais da carreira
                </Button>
                <span className="text-xs text-zinc-500">
                  Modo atual: fixture de teste marcada — nenhum dado real em tela.
                </span>
              </>
            ) : (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowFixture(true)}
                  className="border-zinc-700 bg-transparent text-zinc-300 hover:bg-zinc-800"
                >
                  Ver com dados de teste (fixture 2028)
                </Button>
                <span className="text-xs text-zinc-500">
                  Fallback opcional, claramente marcado — os dados padrão são os da sua carreira.
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    </ProtectedRoute>
  )
}

/* UX-08C.1: as antigas TeamRadarTable/DriverRadarTable/PreviewSection foram
   substituídas pelos painéis de rebranding em radar/RadarTabPanels.tsx
   (Resumo/Equipes/Pilotos, classes rdx-*). Evolução segue inline aqui. */
