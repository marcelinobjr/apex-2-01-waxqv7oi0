/**
 * APEX-UX-PNEUS-STRAT-01 — ENGENHARIA DE PNEUS DO FIM DE SEMANA
 *
 * Esta é a tela da etapa `Strategy` da sequência canônica do fim de semana
 * (weekendStateService.getWeekendStagesSequence). Ela existe porque a etapa
 * estava NA SEQUÊNCIA e SEM BLOCO no WeekendHubPage: o fluxo saltava de `Grid`
 * para `Corrida`, e a única forma de mexer em estratégia era o painel que abre
 * dentro da corrida ao vivo — tarde demais para estudar.
 *
 * O que ela faz, e só isso:
 *   1. MOSTRA o que o Treino Livre mediu: melhor volta por composto, por carro,
 *      a partir das voltas realmente registradas (stintsHistory). Composto não
 *      testado aparece como não medido.
 *   2. COMPARA as estratégias (A/B/C automáticas + personalizadas) com o tempo
 *      total calculado sobre as voltas medidas e a perda de pit-stop do
 *      circuito. Estratégia com composto não medido NÃO recebe número.
 *   3. DEFINE a estratégia de cada carro e grava no plano canônico do evento
 *      (results.strategyPlan) — o mesmo que a corrida usa na largada.
 *
 * Não é o painel antigo de estratégia (StrategyEditorPanel): não edita stint a
 * stint, não mexe em motor/física e não abre a corrida. É estudo e decisão.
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
import type { TyreCompoundExtended } from '@/services/raceInteractiveModel'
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
import { TYRE_HEX, TYRE_SHORT } from '@/design-system/sportColors'

interface Props {
  event: SeasonEventRecord
  career: CareerRecord
  circuit: Circuit | null
  weekendState: WeekendProgressState
  /** Recebe o evento atualizado (results.strategyPlan gravado). */
  onPlanDefined: (event: SeasonEventRecord) => void
  /** Avança a etapa do fim de semana para a corrida. */
  onAdvanceToRace: () => Promise<void> | void
}

const SELO: Record<string, { texto: string; classe: string }> = {
  SOFT: { texto: 'S', classe: 'bg-red-500 text-white' },
  MEDIUM: { texto: 'M', classe: 'bg-yellow-400 text-slate-950' },
  HARD: { texto: 'H', classe: 'bg-slate-200 text-slate-900' },
  INTERMEDIATE: { texto: 'I', classe: 'bg-emerald-500 text-white' },
  WET: { texto: 'W', classe: 'bg-blue-600 text-white' },
}

function fmtVolta(s: number | null | undefined): string {
  if (!s || s <= 0) return '—'
  const m = Math.floor(s / 60)
  const seg = Math.floor(s % 60)
  const ms = Math.round((s % 1) * 1000)
  return `${m}:${seg.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`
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
  const [escolha, setEscolha] = useState<{ car1: string | null; car2: string | null }>({
    car1: null,
    car2: null,
  })

  const isSprint = event.weekend_format === 'SPRINT'

  const carregar = useCallback(async () => {
    setCarregando(true)
    // As estratégias A/B/C não vêm do banco: são derivadas da prévia canônica do
    // motor (buildStrategyPreview) pelo mesmo gerador que o editor usa. Geramos
    // aqui para a comparação ter o que comparar — sem plano paralelo, sem inventar
    // estratégia: é o mesmo `generateAutoStrategies` do editor.
    let autoByCar: { car1: StrategyEntry[]; car2: StrategyEntry[] } = { car1: [], car2: [] }
    try {
      const { buildStrategyPreview } = await import('@/services/raceStrategyService')
      const { generateAutoStrategies } = await import('@/services/strategyEditorService')
      const setups = {
        car1: {
          startingTyre: 'SOFT',
          secondTyre: 'MEDIUM',
          plannedStopLap: 15,
          aggression: 'BALANCED',
        },
        car2: {
          startingTyre: 'MEDIUM',
          secondTyre: 'HARD',
          plannedStopLap: 22,
          aggression: 'BALANCED',
        },
      } as Parameters<typeof buildStrategyPreview>[2]
      const preview = buildStrategyPreview(career, event, setups, isSprint)
      const rainLikely = (preview.weather?.expectedRainLaps || 0) > 0
      autoByCar = {
        car1: (() => {
          const drv = preview.drivers.find((d) => d.carIndex === 1)
          return drv ? generateAutoStrategies(drv, preview.totalLaps, { isSprint, rainLikely }) : []
        })(),
        car2: (() => {
          const drv = preview.drivers.find((d) => d.carIndex === 2)
          return drv ? generateAutoStrategies(drv, preview.totalLaps, { isSprint, rainLikely }) : []
        })(),
      }
    } catch (err) {
      console.warn('[TyreStrategyPanel] sem prévia do motor para gerar A/B/C:', err)
    }

    const dados = await loadEstudoPneus({ eventId: event.id, isSprint, autoByCar })
    setEstudo(dados)
    // Pré-seleção: o que já está definido no plano, senão a mais rápida comparável.
    const pre: { car1: string | null; car2: string | null } = { car1: null, car2: null }
    for (const carIndex of [1, 2] as const) {
      const doPlano = dados.planoDefinido?.drivers?.find((d) => d.carIndex === carIndex)
      if (doPlano) {
        const stintsPlano = doPlano.stints.map((s) => s.compound).join('|')
        const bate = (carIndex === 1 ? dados.library.car1 : dados.library.car2).find(
          (e) => e.stints.map((s) => s.compound).join('|') === stintsPlano,
        )
        if (bate) {
          pre[carIndex === 1 ? 'car1' : 'car2'] = bate.id
          continue
        }
      }
      const melhor = dados.comparacoes.find((c) => c.carIndex === carIndex && c.totalS != null)
      if (melhor) pre[carIndex === 1 ? 'car1' : 'car2'] = melhor.entry.id
    }
    setEscolha(pre)
    setCarregando(false)
  }, [event.id, isSprint, career])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const porCarro = useMemo(() => {
    const map: Record<1 | 2, ComparacaoEstrategia[]> = { 1: [], 2: [] }
    for (const c of estudo?.comparacoes || []) map[c.carIndex].push(c)
    return map
  }, [estudo])

  const carro = useCallback(
    (n: 1 | 2): EstudoCarro | undefined => estudo?.carros.find((c) => c.carIndex === n),
    [estudo],
  )

  const entryEscolhida = useCallback(
    (n: 1 | 2) => {
      const id = n === 1 ? escolha.car1 : escolha.car2
      if (!id) return null
      const lista = n === 1 ? estudo?.library.car1 : estudo?.library.car2
      return lista?.find((e) => e.id === id) || null
    },
    [escolha, estudo],
  )

  /** Draft base do motor: dá grid, paceMode e inventário para o plano canônico. */
  const construirDraft = useCallback(async () => {
    const { buildStrategyPreview } = await import('@/services/raceStrategyService')
    const setups = {
      car1: {
        startingTyre: 'SOFT',
        secondTyre: 'MEDIUM',
        plannedStopLap: 15,
        aggression: 'BALANCED',
      },
      car2: {
        startingTyre: 'MEDIUM',
        secondTyre: 'HARD',
        plannedStopLap: 22,
        aggression: 'BALANCED',
      },
    } as Parameters<typeof buildStrategyPreview>[2]
    const preview = buildStrategyPreview(career, event, setups, isSprint)
    return preview.drivers
  }, [career, event, isSprint])

  const handleDefinir = useCallback(async () => {
    if (definindo) return
    if (!escolha.car1 && !escolha.car2) {
      toast.error('Escolha a estratégia de pelo menos um carro.')
      return
    }
    setDefinindo(true)
    try {
      const draft = await construirDraft()
      const res = await definirEstrategia({
        event,
        career,
        draft,
        escolhida: { car1: entryEscolhida(1), car2: entryEscolhida(2) },
        totalLaps: estudo?.totalLaps || circuit?.voltas || 50,
        isSprint,
      })
      if (!res.ok) {
        toast.error(res.erro || 'Não foi possível definir a estratégia.')
        return
      }
      toast.success('Estratégia definida', {
        description: 'O plano foi gravado no evento e é o que a corrida vai usar na largada.',
      })
      const atualizado = { ...event, results: { ...(event.results || {}), strategyPlan: res.plan } }
      onPlanDefined(atualizado as SeasonEventRecord)
      await carregar()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao definir a estratégia.')
    } finally {
      setDefinindo(false)
    }
  }, [
    definindo,
    escolha,
    construirDraft,
    event,
    career,
    entryEscolhida,
    estudo,
    circuit,
    isSprint,
    onPlanDefined,
    carregar,
  ])

  const handleIniciarCorrida = useCallback(async () => {
    if (!estudo?.planoDefinido) {
      toast.error('Defina a estratégia antes de iniciar a corrida.')
      return
    }
    await onAdvanceToRace()
  }, [estudo, onAdvanceToRace])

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
  const bloqueado = estado === 'sem-treino' || estado === 'sem-estoque' || estado === 'erro'

  return (
    <div className="space-y-4 max-w-[1700px] mx-auto pb-12">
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
              Estude as voltas medidas no treino, compare as estratégias e defina a que a corrida
              vai usar.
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
              size="sm"
              className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs"
              onClick={() => void handleDefinir()}
              disabled={definindo || bloqueado}
            >
              {definindo ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
              )}
              Definir estratégia
            </Button>
            <Button
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
              onClick={() => void handleIniciarCorrida()}
              disabled={!estudo?.planoDefinido}
            >
              Iniciar corrida
              <ArrowRight className="h-3.5 w-3.5 ml-1" />
            </Button>
          </div>
        </div>

        {/* Faixa de condições — mesmo padrão do TL e da Central de Corrida */}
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
          {estudo?.planoDefinido && (
            <>
              <span className="text-slate-700">|</span>
              <span className="flex items-center gap-1.5 text-emerald-400 font-bold">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Plano definido
              </span>
            </>
          )}
        </div>
      </div>

      {/* Bloqueios declarados com motivo */}
      {bloqueado && estudo?.motivo && (
        <div className="rounded-xl border border-amber-500/50 bg-amber-950/25 p-4 flex gap-3">
          <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-amber-200">
              {estado === 'sem-treino'
                ? 'O comparador precisa do treino'
                : estado === 'sem-estoque'
                  ? 'Estoque de pneus indisponível'
                  : 'Não foi possível carregar o estudo'}
            </p>
            <p className="text-xs text-amber-100/80">{estudo.motivo}</p>
            {estado === 'sem-treino' && (
              <p className="text-[11px] text-amber-100/60">
                Rode um stint no Treino Livre deste fim de semana. A comparação usa as voltas
                realmente registradas — nenhum tempo é estimado.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Cards dos dois carros: o que o treino mediu */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {([1, 2] as const).map((n) => {
          const c = carro(n)
          if (!c) return null
          const escolhidaId = n === 1 ? escolha.car1 : escolha.car2
          const medidos = COMPOUND_ORDER.filter((comp) => c.medido[comp])
          return (
            <Card
              key={n}
              className={`bg-slate-900/90 border-slate-800 ${
                escolhidaId ? 'ring-1 ring-cyan-500/40' : ''
              }`}
            >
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
                {/* Tempo por composto medido */}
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
                            className={`inline-flex items-center justify-center w-4 h-4 rounded-full text-[9px] font-black ${SELO[comp].classe}`}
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
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Estratégias comparadas deste carro */}
                <div>
                  <p className="text-[9px] font-mono uppercase tracking-wider text-slate-500 mb-1.5">
                    Comparação de estratégias
                  </p>
                  <div className="space-y-1.5">
                    {(porCarro[n] || []).length === 0 && (
                      <p className="text-[10px] font-mono text-slate-500">
                        Nenhuma estratégia disponível para este carro.
                      </p>
                    )}
                    {(porCarro[n] || []).map((cmp) => {
                      const ativa = escolhidaId === cmp.entry.id
                      return (
                        <button
                          key={cmp.entry.id}
                          type="button"
                          onClick={() =>
                            setEscolha((p) => ({ ...p, [n === 1 ? 'car1' : 'car2']: cmp.entry.id }))
                          }
                          className={`w-full text-left rounded-lg border px-2 py-1.5 transition-colors ${
                            ativa
                              ? 'border-cyan-500/70 bg-cyan-500/10'
                              : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`text-[9px] font-mono font-black px-1 rounded ${
                                  ativa
                                    ? 'bg-cyan-500 text-slate-950'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {cmp.entry.letter}
                              </span>
                              <span className="text-[11px] text-slate-200 font-medium truncate">
                                {cmp.entry.name}
                              </span>
                            </span>
                            <span
                              className={`text-[11px] font-mono font-bold shrink-0 ${
                                cmp.totalS != null ? 'text-cyan-300' : 'text-slate-500'
                              }`}
                            >
                              {cmp.totalS != null ? formatEstimatedTime(cmp.totalS) : '—'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 mt-1">
                            {cmp.entry.stints.map((s, i) => (
                              <span
                                key={`${cmp.entry.id}-${i}`}
                                className="inline-flex items-center gap-0.5"
                              >
                                <span
                                  className="w-2.5 h-2.5 rounded-full"
                                  style={{ backgroundColor: TYRE_HEX[s.compound] }}
                                />
                                <span className="text-[8px] font-mono text-slate-500">
                                  {s.plannedStartLap}
                                </span>
                                {i < cmp.entry.stints.length - 1 && (
                                  <span className="text-[8px] text-slate-600">·</span>
                                )}
                              </span>
                            ))}
                            <span className="text-[8px] font-mono text-slate-600 ml-auto">
                              {cmp.entry.plannedStops}{' '}
                              {cmp.entry.plannedStops === 1 ? 'parada' : 'paradas'}
                            </span>
                          </div>
                          {cmp.motivo && (
                            <p className="text-[9px] font-mono text-amber-400/90 mt-1 leading-snug">
                              {cmp.motivo}
                            </p>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Estratégia escolhida, em detalhe */}
                {(() => {
                  const entry = entryEscolhida(n)
                  if (!entry) return null
                  return (
                    <div className="rounded-lg border border-cyan-500/40 bg-cyan-950/20 p-2 space-y-1.5">
                      <p className="text-[9px] font-mono uppercase tracking-wider text-cyan-300">
                        Escolhida: {entry.name}
                      </p>
                      {entry.stints.map((s) => (
                        <div
                          key={`${entry.id}-d-${s.stintIndex}`}
                          className="flex items-center justify-between text-[10px] font-mono"
                        >
                          <span className="flex items-center gap-1.5 text-slate-200">
                            <span
                              className="w-3 h-3 rounded-full"
                              style={{ backgroundColor: TYRE_HEX[s.compound] }}
                            />
                            {COMPOUND_NAME[s.compound]}
                            {s.tyreSetLabel && (
                              <span className="text-slate-500">{s.tyreSetLabel}</span>
                            )}
                          </span>
                          <span className="text-slate-400">
                            volta {s.plannedStartLap}
                            {s.endLap ? ` → ${s.endLap}` : ''}
                          </span>
                        </div>
                      ))}
                      {entry.regulationOk ? (
                        <p className="text-[9px] font-mono text-emerald-400 flex items-center gap-1">
                          <CheckCircle2 className="h-2.5 w-2.5" /> Regulamento atendido
                        </p>
                      ) : (
                        <p className="text-[9px] font-mono text-amber-400 flex items-start gap-1">
                          <AlertTriangle className="h-2.5 w-2.5 mt-0.5 shrink-0" />
                          {entry.regulationIssues.join(' ')}
                        </p>
                      )}
                      {entry.operationalIssues.length > 0 && (
                        <p className="text-[9px] font-mono text-red-400">
                          {entry.operationalIssues.join(' ')}
                        </p>
                      )}
                    </div>
                  )
                })()}
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* Plano definido */}
      <Card className="bg-slate-900/90 border-slate-800">
        <CardHeader className="pb-2 border-b border-slate-800">
          <CardTitle className="text-[11px] font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <Clock className="h-3.5 w-3.5 text-cyan-400" /> Plano que a corrida vai usar
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-3">
          {estudo?.planoDefinido ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {estudo.planoDefinido.drivers.map((d) => (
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
                    {d.stints.map((s) => (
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
                        </span>
                        <span className="text-slate-500">
                          {s.plannedStartLap}
                          {s.tyreSetId ? ` · ${s.tyreSetId.slice(-4)}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex items-start gap-2 text-[11px] text-slate-400 font-mono">
              <Info className="h-3.5 w-3.5 text-slate-500 mt-0.5 shrink-0" />
              Nenhuma estratégia definida ainda. Escolha uma acima e use “Definir estratégia”.
            </div>
          )}
        </CardContent>
      </Card>

      {/* Cobertura de testes do treino */}
      <Card className="bg-slate-900/90 border-slate-800">
        <CardHeader className="pb-2 border-b border-slate-800">
          <CardTitle className="text-[11px] font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <Info className="h-3.5 w-3.5 text-cyan-400" /> Cobertura do treino
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-3 space-y-2">
          {([1, 2] as const).map((n) => {
            const c = carro(n)
            if (!c) return null
            const medidos = COMPOUND_ORDER.filter((comp) => c.medido[comp]).length
            const pct = Math.round((medidos / COMPOUND_ORDER.length) * 100)
            return (
              <div key={n}>
                <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                  <span className="text-slate-400">
                    Carro #{n} · {medidos} de {COMPOUND_ORDER.length} compostos com volta medida
                  </span>
                  <span className="text-slate-500">
                    {c.sessoesComDado.length > 0
                      ? c.sessoesComDado.join(' · ')
                      : 'nenhum treino com stint'}
                  </span>
                </div>
                <Progress value={pct} className="h-1.5" />
              </div>
            )
          })}
          <p className="text-[10px] font-mono text-slate-500 pt-1">
            O comparador só calcula tempo para estratégia cujos compostos foram medidos no treino.
          </p>
        </CardContent>
      </Card>

      <div className="text-center pt-2">
        <Button
          variant="outline"
          size="sm"
          className="border-slate-700 bg-slate-800 text-slate-200 text-xs"
          onClick={() => window.open('/equipe/pneus', '_blank')}
        >
          Abrir a Engenharia de Pneus completo
          <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
        </Button>
      </div>
    </div>
  )
}

export default TyreStrategyPanel
