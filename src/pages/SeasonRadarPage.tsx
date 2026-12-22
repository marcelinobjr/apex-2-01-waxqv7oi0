/**
 * APEX-SEASON-RADAR-01 — RADAR DA TEMPORADA (Fase FA: dados reais, só leitura).
 *
 * Página própria em /radar-temporada com as 4 áreas da spec:
 *   A. Preview da temporada
 *   B. Radar de Equipes
 *   C. Radar de Pilotos
 *   D. Evolução da Temporada (curvas projeção vs real)
 * + painel exclusivo da equipe do jogador na aba Resumo.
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
import { AlertTriangle, ArrowLeft, Database, LogIn, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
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
import { RADAR_METHODOLOGY_VERSION } from '@/services/seasonRadarProjection'
import { buildSeasonRadarFixture2028 } from '@/services/seasonRadarFixtures2028'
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
import { EvolutionSection } from '@/components/season/radar/SeasonRadarEvolution'
import '@/components/season/radar/radar-tab-panels.css'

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
              <Tabs defaultValue="resumo" className="space-y-4">
                <TabsList className="bg-zinc-900 border border-zinc-800 flex-wrap h-auto">
                  <TabsTrigger value="resumo">Resumo</TabsTrigger>
                  <TabsTrigger value="equipes">Equipes</TabsTrigger>
                  <TabsTrigger value="pilotos">Pilotos</TabsTrigger>
                  <TabsTrigger value="evolucao">Evolução</TabsTrigger>
                </TabsList>

                <TabsContent value="resumo" className="mt-4">
                  <RadarResumoTab view={view} nome={nome} etapasOficiais={etapasOficiais} />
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
   (Resumo/Equipes/Pilotos, classes rdx-*). Evolução usa SeasonRadarEvolution. */
