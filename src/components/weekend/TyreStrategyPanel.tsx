/**
 * APEX-UX-PNEUS-STRAT-01 — ENGENHARIA DE PNEUS DO FIM DE SEMANA
 *
 * É a tela da etapa `Strategy` da sequência canônica do fim de semana
 * (weekendStateService.getWeekendStagesSequence). A etapa já existia na
 * sequência entre `Grid` e `Corrida` e NÃO tinha bloco no WeekendHubPage — o
 * fluxo saltava de Grid para Corrida e a estratégia só podia ser mexida dentro
 * da corrida ao vivo, tarde demais para estudar e decidir.
 *
 * O QUE ESTA TELA DEFINE (pedido do dono, 24/12/2026):
 *   "quero que isto seja definido na engenharia dos pneus. tem que aparecer
 *    antes da corrida e definir as paradas com a engenharia dos pneus."
 *
 *   - as PARADAS de cada carro: quantos stints, em que volta cada um começa e
 *     termina, com que composto e com QUAL JOGO FÍSICO (conjunto do estoque);
 *   - o que o TREINO mediu (melhor volta por composto, por carro), para a
 *     decisão não ser no escuro;
 *   - a comparação de tempo entre os planos, calculada sobre as voltas medidas
 *     e a perda de pit-stop do circuito;
 *   - e grava o resultado como o PLANO DA CORRIDA (results.strategyPlan), que é
 *     o mesmo registro que o gate de largada lê.
 *
 * O que NÃO se perdeu:
 *   - o editor A/B/C + personalizadas continua sendo o mesmo serviço
 *     (`useStrategyEditor` / `strategyEditorService`): criar, duplicar,
 *     renomear, alterar voltas/composto e excluir;
 *   - a validação regulamentar (2 compostos secos) e a operacional (jogo
 *     indisponível, dupla alocação, voltas inválidas);
 *   - a persistência da biblioteca no evento (strategyEditorLibrary /
 *     strategyEditorSelection), que já era a fonte de verdade.
 *
 * Regras: não altera motor, física, algoritmos de acerto, inventário nem
 * consumo; indisponível é dito com motivo, nunca com zero inventado.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CircleDot,
  Clock,
  ExternalLink,
  Fuel,
  Gauge,
  Info,
  Loader2,
  RefreshCw,
  Thermometer,
  Timer,
} from 'lucide-react'
import { toast } from 'sonner'
import type { SeasonEventRecord } from '@/services/teamManagement'
import type { CareerRecord } from '@/services/career'
import type { Circuit } from '@/data/game'
import type { RaceStrategyPlan, TyreCompoundExtended } from '@/services/raceInteractiveModel'
import type { WeekendProgressState } from '@/services/weekendModel'
import {
  COMPOUND_NAME,
  COMPOUND_ORDER,
  formatEstimatedTime,
  definirEstrategia,
  loadEstudoPneus,
  type ComparacaoEstrategia,
  type EstudoCarro,
  type EstudoPneus,
} from '@/services/tyreStrategyStudyService'
// STRAT-DRAG-01 (27/12/2026) — pedido do dono: "a edição da estratégia esta ruim,
// melhora pra mim, quero poder construir a estratégia que eu quiser de modo
// fácil, interativo, toutch ou mouse e dinâmico". O painel antigo (cards com
// <input type="number">) foi trocado pelo editor por arrasto, com a imagem do
// pneu e o parecer do engenheiro. O `StrategyEditorPanel` continua no código
// como referência, mas não é mais montado aqui.
import { StrategyDragPanel } from '@/components/weekend/StrategyDragPanel'
import { TrackSurfaceCard } from '@/components/weekend/TrackSurfaceCard'
import {
  buildStrategyPreview,
  type DriverStrategyPreview,
  type RaceStrategyPreview,
} from '@/services/raceStrategyService'
import type { CarSetupConfig } from '@/services/raceEngine'
import { TYRE_HEX, TYRE_SHORT } from '@/design-system/sportColors'

interface Props {
  event: SeasonEventRecord
  career: CareerRecord
  circuit: Circuit | null
  weekendState: WeekendProgressState
  /** Recebe o evento atualizado (results.strategyPlan gravado). */
  onPlanDefined: (event: SeasonEventRecord) => void
  /**
   * Avança para o GRID DE LARGADA (a etapa seguinte na ordem correta:
   * classificação homologada -> engenharia de pneus -> grid -> corrida).
   * Quem larga é o botão do grid.
   */
  onAdvanceToRace: () => Promise<void> | void
}

const SELO: Record<string, string> = {
  SOFT: 'bg-red-500 text-white',
  MEDIUM: 'bg-yellow-400 text-slate-950',
  HARD: 'bg-slate-200 text-slate-900',
  INTERMEDIATE: 'bg-emerald-500 text-white',
  WET: 'bg-blue-600 text-white',
}

function fmtVolta(s: number | null | undefined): string {
  if (!s || s <= 0) return '—'
  const m = Math.floor(s / 60)
  const seg = Math.floor(s % 60)
  const ms = Math.round((s % 1) * 1000)
  return `${m}:${seg.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`
}

/** Setups neutros só para o motor montar a prévia (não é acerto de carro). */
const SETUPS_NEUTROS: { car1: CarSetupConfig; car2: CarSetupConfig } = {
  car1: { startingTyre: 'SOFT', secondTyre: 'MEDIUM', plannedStopLap: 15, aggression: 'BALANCED' },
  car2: { startingTyre: 'MEDIUM', secondTyre: 'HARD', plannedStopLap: 22, aggression: 'BALANCED' },
}

export function TyreStrategyPanel({
  event,
  career,
  circuit,
  weekendState,
  onPlanDefined,
  onAdvanceToRace,
}: Props) {
  const [estudo, setEstudo] = useState<EstudoPneus | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [definindo, setDefinindo] = useState(false)
  const [erroDefinir, setErroDefinir] = useState<string | null>(null)
  const [aba, setAba] = useState<'paradas' | 'estudo'>('paradas')

  const isSprint = event.weekend_format === 'SPRINT'

  const carregar = useCallback(async () => {
    setCarregando(true)
    const dados = await loadEstudoPneus({ eventId: event.id, isSprint, circuit })
    setEstudo(dados)
    setCarregando(false)
  }, [event.id, isSprint, circuit])

  useEffect(() => {
    void carregar()
  }, [carregar])

  /**
   * Prévia canônica do motor. Precisa dela o editor de estratégia (que trabalha
   * sobre `RaceStrategyPreview` + o draft dos dois pilotos). Se o motor não
   * devolver os dois carros do jogador, montamos o fallback com o inventário
   * REAL do evento — sem isso a tela de definição ficaria sem carros.
   */
  const [preview, setPreview] = useState<RaceStrategyPreview | null>(null)
  const [draft, setDraft] = useState<DriverStrategyPreview[] | null>(null)

  useEffect(() => {
    if (!estudo || estudo.drafts.length === 0) {
      setPreview(null)
      setDraft(null)
      return
    }
    // O draft vem do próprio estudo (estoque real do evento). A prévia é a
    // canônica quando ela traz os carros; senão é montada sobre esse draft.
    let canonica: RaceStrategyPreview | null = null
    try {
      canonica = buildStrategyPreview(career, event, SETUPS_NEUTROS, isSprint)
    } catch {
      canonica = null
    }
    const temDois = (canonica?.drivers?.length || 0) >= 2
    const drivers = temDois ? (canonica as RaceStrategyPreview).drivers : estudo.drafts
    const base: RaceStrategyPreview = {
      totalLaps: canonica?.totalLaps || estudo.totalLaps || circuit?.voltas || 50,
      circuitName: canonica?.circuitName || circuit?.nome || event.track_name || 'GP',
      drivers,
      weather:
        canonica?.weather ||
        ({
          baseCondition: (event.weather?.condition || 'SECO') as
            | 'SECO'
            | 'NUBLADO'
            | 'CHUVA_LEVE'
            | 'CHUVA_FORTE',
          conditionLabel: event.weather?.condition || 'Seco',
          rainIntensityPct: 0,
          airTempC: event.weather?.airTempC ?? 24,
          trackTempC: event.weather?.trackTempC ?? 34,
          expectedRainLaps: 0,
          expectedRainTurnPoints: [],
        } as RaceStrategyPreview['weather']),
    }
    setPreview(base)
    setDraft(drivers)
  }, [estudo, career, event, isSprint, circuit])

  const plameDefinido: RaceStrategyPlan | null = estudo?.planoDefinido || null

  const handleDefinir = useCallback(async () => {
    if (definindo) return
    if (!draft || draft.length === 0) {
      setErroDefinir('Os carros desta equipe ainda não estão identificados. Nada foi gravado.')
      return
    }
    setDefinindo(true)
    setErroDefinir(null)
    try {
      const res = await definirEstrategia({
        event,
        career,
        carros: estudo?.carros,
        draft,
        // O plano sai do DRAFT: é nele que o editor aplicou a escolha por carro
        // (applyEntryToPreview). Passar `null` aqui manteria o que está no draft.
        escolhida: { car1: null, car2: null },
        totalLaps: preview?.totalLaps || estudo?.totalLaps || circuit?.voltas || 50,
        isSprint,
      })
      if (!res.ok) {
        setErroDefinir(res.erro || 'Não foi possível definir a estratégia.')
        toast.error(res.erro || 'Não foi possível definir a estratégia.')
        return
      }
      toast.success('Estratégia definida', {
        description: 'As paradas foram gravadas no evento e são o plano que a corrida vai usar.',
      })
      const atualizado = { ...event, results: { ...(event.results || {}), strategyPlan: res.plan } }
      onPlanDefined(atualizado as SeasonEventRecord)
      await carregar()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao definir a estratégia.'
      setErroDefinir(msg)
      toast.error(msg)
    } finally {
      setDefinindo(false)
    }
  }, [definindo, draft, event, career, estudo, preview, circuit, isSprint, onPlanDefined, carregar])

  const handleIniciarCorrida = useCallback(async () => {
    if (!plameDefinido) {
      toast.error('Defina as paradas antes de iniciar a corrida.')
      return
    }
    await onAdvanceToRace()
  }, [plameDefinido, onAdvanceToRace])

  const porCarro = useMemo(() => {
    const map: Record<1 | 2, ComparacaoEstrategia[]> = { 1: [], 2: [] }
    for (const c of estudo?.comparacoes || []) map[c.carIndex].push(c)
    return map
  }, [estudo])

  const carro = useCallback(
    (n: 1 | 2): EstudoCarro | undefined => estudo?.carros.find((c) => c.carIndex === n),
    [estudo],
  )

  /* ------------------------------------------------------------- render */

  if (carregando && !estudo) {
    return (
      <Card className="bg-slate-900 border-slate-800">
        <CardContent className="py-12 text-center space-y-3">
          <Loader2 className="h-6 w-6 text-cyan-400 animate-spin mx-auto" />
          <p className="text-sm text-slate-300">Lendo o que o treino mediu…</p>
        </CardContent>
      </Card>
    )
  }

  const estado = estudo?.status || 'erro'
  const semTreino = estado === 'sem-treino'
  const semDados =
    estado === 'sem-estoque' ||
    estado === 'erro' ||
    estado === 'sem-evento' ||
    estado === 'sem-carreira'

  return (
    <div className="space-y-4 max-w-[1700px] mx-auto pb-12">
      {/* TRACK-01 (28/12/2026): a superfície da pista, antes de tudo. O jogador
          precisa saber em que pista vai apostar a estratégia — se ela está
          emborrachando, suja ou lavada pela chuva. */}
      <TrackSurfaceCard
        weekendProgress={weekendState}
        circuitId={event.circuit_id}
        circuitType={circuit?.tipo}
        circuitName={event.track_name}
        sessionCode={weekendState?.currentStage}
        trackTempC={null}
      />

      {/* Cabeçalho */}
      <div className="rounded-xl border border-slate-700/60 bg-slate-900/80 shadow-lg p-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="text-[10px] font-mono uppercase tracking-wider text-cyan-400">
              {event.track_name} {isSprint ? '• Sprint' : '• GP'} • Etapa Strategy
            </p>
            <h1 className="text-xl font-extrabold tracking-tight text-white flex items-center gap-2 flex-wrap">
              <CircleDot className="h-5 w-5 text-cyan-400" />
              Engenharia de Pneus
              <span className="text-[10px] font-mono font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-cyan-500 text-slate-950">
                antes da corrida
              </span>
            </h1>
            <p className="text-[11px] text-slate-400">
              Defina os stints, as voltas de parada e os jogos de pneu dos dois carros. É esta
              definição que a corrida usa na largada. Estudo e dados vêm do Treino Livre, ao vivo,
              durante o fim de semana.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="border-slate-700 bg-slate-800 text-slate-200 text-xs"
              onClick={() => void carregar()}
              disabled={carregando}
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${carregando ? 'animate-spin' : ''}`} />
              Reler treino
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="border-cyan-700/60 bg-cyan-950/40 text-cyan-200 text-xs"
              onClick={() => window.open(`/equipe/pneus?event=${event.id}`, '_blank')}
              title="Abre a Engenharia de Pneus em outra aba, já neste fim de semana"
            >
              <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
              Abrir engenharia em outra aba
            </Button>
            <Button
              size="sm"
              className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs"
              onClick={() => void handleDefinir()}
              disabled={definindo || semDados}
            >
              {definindo ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
              )}
              Definir as paradas
            </Button>
            <Button
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
              onClick={() => void handleIniciarCorrida()}
              disabled={!plameDefinido}
            >
              Ir para o Grid de Largada
              <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </div>
        </div>

        {/* Faixa de condições */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-3 mt-3 border-t border-slate-800 text-[11px] font-mono">
          <span className="flex items-center gap-1.5">
            <Gauge className="h-3.5 w-3.5 text-cyan-400" />
            <span className="text-slate-400">Voltas</span>
            <span className="text-white font-bold">{estudo?.totalLaps || '—'}</span>
          </span>
          <span className="text-slate-700">|</span>
          <span className="flex items-center gap-1.5">
            <Timer className="h-3.5 w-3.5 text-amber-400" />
            <span className="text-slate-400">Perda no box</span>
            <span className="text-white font-bold">
              {typeof circuit?.perdaPitStopS === 'number'
                ? `${circuit.perdaPitStopS.toFixed(1)} s`
                : '—'}
            </span>
          </span>
          <span className="text-slate-700">|</span>
          <span className="flex items-center gap-1.5">
            <Thermometer className="h-3.5 w-3.5 text-orange-400" />
            <span className="text-slate-400">Pista</span>
            <span className="text-white font-bold">
              {event.weather?.trackTempC != null ? `${event.weather.trackTempC}°C` : '—'}
            </span>
          </span>
          <span className="text-slate-700">|</span>
          <span className="flex items-center gap-1.5">
            <Fuel className="h-3.5 w-3.5 text-emerald-400" />
            <span className="text-slate-400">Clima</span>
            <span className="text-white font-bold">{event.weather?.condition || 'SECO'}</span>
          </span>
          {plameDefinido && (
            <>
              <span className="text-slate-700">|</span>
              <span className="flex items-center gap-1.5 text-emerald-400 font-bold">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Paradas definidas
              </span>
            </>
          )}
        </div>
      </div>

      {/* Erro persistente na tela */}
      {erroDefinir && (
        <div className="rounded-xl border border-red-500/60 bg-red-950/30 p-3 flex gap-2 items-start">
          <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
          <p className="text-xs text-red-100 font-mono">{erroDefinir}</p>
        </div>
      )}

      {/* Bloqueio sem estoque/erro: declara o motivo e para aqui */}
      {semDados && estudo?.motivo && (
        <div className="rounded-xl border border-amber-500/50 bg-amber-950/25 p-4 flex gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-amber-200">Não há como definir as paradas ainda</p>
            <p className="text-xs text-amber-100/80">{estudo.motivo}</p>
          </div>
        </div>
      )}

      {/* Aviso quando não há treino: a definição continua possível, o cálculo não */}
      {semTreino && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-3 flex gap-2 items-start">
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-bold text-amber-200">
              Sem medição de treino neste fim de semana
            </p>
            <p className="text-[11px] text-amber-100/70">
              Você pode definir as paradas normalmente — o que não aparece é a comparação de tempo,
              que precisa das voltas medidas. Rode um stint no Treino Livre para vê-la.
            </p>
          </div>
        </div>
      )}

      {/* Abas: Paradas (definição) | Estudo (o que o treino mediu) */}
      {!semDados && (
        <>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setAba('paradas')}
              className={`flex-1 rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${
                aba === 'paradas'
                  ? 'border-cyan-500 bg-cyan-500/10 text-cyan-300'
                  : 'border-slate-800 bg-slate-900/60 text-slate-400'
              }`}
            >
              Definir as paradas
            </button>
            <button
              type="button"
              onClick={() => setAba('estudo')}
              className={`flex-1 rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${
                aba === 'estudo'
                  ? 'border-cyan-500 bg-cyan-500/10 text-cyan-300'
                  : 'border-slate-800 bg-slate-900/60 text-slate-400'
              }`}
            >
              Estudo do treino
            </button>
          </div>

          {aba === 'paradas' && (
            <>
              {preview && draft ? (
                <Card className="bg-slate-900/90 border-slate-800">
                  <CardHeader className="pb-2 border-b border-slate-800">
                    <CardTitle className="text-[11px] font-bold text-white uppercase tracking-wider flex items-center gap-2">
                      <Clock className="h-3.5 w-3.5 text-cyan-400" />
                      Stints, paradas e jogos de pneu — os dois carros
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-3">
                    {/* `onApply` atualiza o draft: a escolha de estratégia do editor
                        (applyEntryToPreview) e os jogos de pneu de cada stint passam
                        a viver AQUI. É deste draft que "Definir as paradas" monta o
                        plano — antes ele era descartado e o clique gravava vazio. */}
                    <StrategyDragPanel
                      preview={preview}
                      event={event}
                      isSprint={isSprint}
                      draft={draft}
                      onApply={(atualizado) => setDraft(atualizado)}
                    />
                  </CardContent>
                </Card>
              ) : (
                <Card className="bg-slate-900/90 border-slate-800">
                  <CardContent className="py-8 text-center space-y-2">
                    <Info className="h-6 w-6 text-slate-500 mx-auto" />
                    <p className="text-xs text-slate-400">
                      Não foi possível montar a prévia de estratégia para os dois carros.
                    </p>
                    <p className="text-[11px] text-slate-500">
                      O estoque deste fim de semana precisa existir para o editor abrir.
                    </p>
                  </CardContent>
                </Card>
              )}
            </>
          )}

          {aba === 'estudo' && (
            <div className="space-y-3">
              {/* Cards dos dois carros: o que o treino mediu + comparação */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {([1, 2] as const).map((n) => {
                  const c = carro(n)
                  if (!c) return null
                  return (
                    <Card key={n} className="bg-slate-900/90 border-slate-800">
                      <CardHeader className="pb-2 border-b border-slate-800">
                        <CardTitle className="text-sm font-bold text-white flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2">
                            <span className="text-[10px] font-mono font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-cyan-500 text-slate-950">
                              Carro #{n}
                            </span>
                            {c.driverName}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 font-normal">
                            {c.voltasMedidas} voltas medidas
                          </span>
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="pt-3 space-y-3">
                        <div>
                          <p className="text-[9px] font-mono uppercase tracking-wider text-slate-500 mb-1.5">
                            Melhor volta por composto (medida no treino)
                          </p>
                          <div className="grid grid-cols-5 gap-1.5">
                            {COMPOUND_ORDER.map((comp) => {
                              const m = c.medido[comp]
                              return (
                                <div
                                  key={comp}
                                  className={`rounded border px-1 py-1.5 text-center ${
                                    m
                                      ? 'border-slate-700 bg-slate-950/70'
                                      : 'border-slate-800/60 bg-slate-950/30 opacity-50'
                                  }`}
                                  title={m ? `${m.laps} voltas` : 'Não testado neste treino'}
                                >
                                  <span
                                    className={`inline-flex items-center justify-center w-4 h-4 rounded-full text-[9px] font-black ${SELO[comp]}`}
                                    style={{ backgroundColor: m ? TYRE_HEX[comp] : undefined }}
                                  >
                                    {TYRE_SHORT[comp]}
                                  </span>
                                  <p className="text-[10px] font-mono text-slate-200 font-bold mt-1">
                                    {m ? fmtVolta(m.bestLapS) : '—'}
                                  </p>
                                  <p className="text-[8px] font-mono text-slate-500">
                                    {m ? `${m.laps}v` : 'sem dado'}
                                  </p>
                                  <p
                                    className={`text-[8px] font-mono ${
                                      m?.degradacaoSPerLap != null
                                        ? 'text-amber-400'
                                        : 'text-slate-600'
                                    }`}
                                    title="Queda de rendimento por volta medida neste stint"
                                  >
                                    {m?.degradacaoSPerLap != null
                                      ? `+${m.degradacaoSPerLap.toFixed(3)}s/v`
                                      : 'sem curva'}
                                  </p>
                                </div>
                              )
                            })}
                          </div>
                        </div>

                        <div>
                          <p className="text-[9px] font-mono uppercase tracking-wider text-slate-500 mb-1.5">
                            Tempo total por estratégia
                          </p>
                          <div className="space-y-1">
                            {(porCarro[n] || []).length === 0 && (
                              <p className="text-[10px] font-mono text-slate-500">
                                Nenhuma estratégia disponível para este carro.
                              </p>
                            )}
                            {(porCarro[n] || []).slice(0, 6).map((cmp) => (
                              <div
                                key={cmp.entry.id}
                                className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/50 px-2 py-1"
                              >
                                <span className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-[9px] font-mono font-black px-1 rounded bg-slate-800 text-slate-400">
                                    {cmp.entry.letter}
                                  </span>
                                  <span className="text-[10px] text-slate-200 truncate">
                                    {cmp.entry.name}
                                  </span>
                                </span>
                                <span
                                  className={`text-[10px] font-mono font-bold shrink-0 ${
                                    cmp.totalS != null ? 'text-cyan-300' : 'text-slate-500'
                                  }`}
                                  title={cmp.motivo || undefined}
                                >
                                  {cmp.totalS != null ? formatEstimatedTime(cmp.totalS) : '—'}
                                </span>
                                {cmp.totalS != null && (
                                  <span
                                    className={`text-[8px] font-mono shrink-0 ${
                                      cmp.degradacaoMedida ? 'text-emerald-400' : 'text-amber-500'
                                    }`}
                                    title={
                                      cmp.degradacaoMedida
                                        ? 'Inclui a degradação medida no treino'
                                        : 'Só ritmo: falta curva de degradação medida'
                                    }
                                  >
                                    {cmp.degradacaoMedida ? 'c/ degrad.' : 'só ritmo'}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                            <span className="text-slate-400">
                              Cobertura: {COMPOUND_ORDER.filter((x) => c.medido[x]).length} de 5
                              compostos
                            </span>
                            <span className="text-slate-500">
                              {c.sessoesComDado.length > 0
                                ? c.sessoesComDado.join(' · ')
                                : 'sem stint'}
                            </span>
                          </div>
                          <Progress
                            value={(COMPOUND_ORDER.filter((x) => c.medido[x]).length / 5) * 100}
                            className="h-1.5"
                          />
                        </div>
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
              <p className="text-[10px] font-mono text-slate-500 text-center">
                O comparador só calcula tempo para estratégia cujos compostos foram medidos no
                treino. Composto sem volta medida aparece como “—”, nunca com número estimado.
              </p>
            </div>
          )}
        </>
      )}

      {/* Plano definido: o que a corrida vai usar */}
      <Card className="bg-slate-900/90 border-slate-800">
        <CardHeader className="pb-2 border-b border-slate-800">
          <CardTitle className="text-[11px] font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <Clock className="h-3.5 w-3.5 text-cyan-400" /> Paradas que a corrida vai usar
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-3">
          {plameDefinido ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {plameDefinido.drivers.map((d) => (
                <div
                  key={d.driverId}
                  className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5"
                >
                  <p className="text-[11px] font-bold text-white mb-1.5 flex items-center gap-2">
                    <span className="text-[9px] font-mono font-black px-1 rounded bg-slate-800 text-slate-300">
                      #{d.carIndex}
                    </span>
                    {d.driverName}
                    <Badge
                      variant="outline"
                      className="ml-auto text-[9px] border-slate-700 text-slate-400"
                    >
                      {d.paceMode}
                    </Badge>
                  </p>
                  <div className="space-y-1">
                    {d.stints.map((s, i) => {
                      const proximo = d.stints[i + 1]
                      return (
                        <div
                          key={`${d.driverId}-${s.stintIndex}`}
                          className="flex items-center justify-between text-[10px] font-mono"
                        >
                          <span className="flex items-center gap-1.5 text-slate-200">
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: TYRE_HEX[s.compound] }}
                            />
                            {COMPOUND_NAME[s.compound]}
                            {s.tyreSetId && (
                              <span className="text-slate-500">
                                {s.tyreSetId.replace(/[^0-9]/g, '').slice(-2)}
                              </span>
                            )}
                          </span>
                          <span className="text-slate-500">
                            V{s.plannedStartLap}
                            {proximo ? ` → V${proximo.plannedStartLap}` : ''}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                  <p className="text-[9px] font-mono text-slate-500 mt-1.5">
                    {d.stints.length} stints · {d.stints.length - 1}{' '}
                    {d.stints.length - 1 === 1 ? 'parada' : 'paradas'}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-start gap-2 text-[11px] text-slate-400 font-mono">
              <Info className="h-3.5 w-3.5 text-slate-500 mt-0.5 shrink-0" />
              Nenhuma parada definida ainda. Ajuste os stints em “Definir as paradas” e use “Definir
              as paradas” no topo.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export default TyreStrategyPanel
