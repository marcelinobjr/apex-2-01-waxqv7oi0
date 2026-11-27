/**
 * APEX GP Manager 2.0 — Stint Engineering Analysis Panel Component
 * Rodada TL1-PNEUS-SETUP-01B2A: "Análise de engenharia após os stints"
 *
 * Apresenta:
 * 1. Setup efetivamente utilizado no stint (exclusivamente os 5 parâmetros homologados, sem cambagem).
 * 2. Pontuação real de balanço do acerto e adaptação.
 * 3. Tempo de volta e evolução dentro do stint (medições reais).
 * 4. Comparativo detalhado com stints anteriores do mesmo carro (com restrições de comparabilidade).
 * 5. Diagnóstico técnico dos parâmetros de setup (inferências técnicas rotuladas).
 * 6. Sugestões direcionais para o próximo teste (sem revelar o valor exato).
 */

import React, { useState } from 'react'
import type { Circuit } from '@/data/game'
import { findCanonicalDriver } from '@/data/game'
import { getDriverPortrait, DRIVER_PORTRAIT_PLACEHOLDER } from '@/lib/assets'
import type { FreePracticeSessionData } from '@/services/weekendModel'
import {
  buildStintEngineeringAnalysis,
  type ParameterDiagnostic,
  type DirectionalSuggestion,
  type StintComparisonItem,
  type DriverStintImpression,
} from '@/services/stintEngineeringService'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  CheckCircle2,
  ChevronRight,
  Gauge,
  HelpCircle,
  Info,
  Lightbulb,
  MessageSquare,
  Sliders,
  TrendingDown,
  TrendingUp,
  User,
  Zap,
} from 'lucide-react'

interface StintEngineeringAnalysisPanelProps {
  sessionData: FreePracticeSessionData
  activeCar: 1 | 2
  driverName: string
  circuit: Circuit
  onNavigateToSetup?: () => void
}

export const StintEngineeringAnalysisPanel: React.FC<StintEngineeringAnalysisPanelProps> = ({
  sessionData,
  activeCar,
  driverName,
  circuit,
  onNavigateToSetup,
}) => {
  const carKey = activeCar === 1 ? 'car1' : 'car2'
  const stints = sessionData.stintsHistory?.[carKey] || []

  // Permite selecionar qual stint do histórico inspecionar (padrão: o mais recente)
  const [selectedStintId, setSelectedStintId] = useState<string | undefined>(
    stints.length > 0 ? stints[stints.length - 1].id : undefined,
  )

  // Sempre sincroniza com o último stint caso o atual não exista ou novo stint tenha sido completado
  const activeSelectedId = stints.some((s) => s.id === selectedStintId)
    ? selectedStintId
    : stints.length > 0
      ? stints[stints.length - 1].id
      : undefined

  const analysis = activeSelectedId
    ? buildStintEngineeringAnalysis(sessionData, activeCar, circuit, activeSelectedId)
    : null

  const formatLapTime = (timeS: number) => {
    if (!timeS || timeS <= 0 || isNaN(timeS)) return '--:--.---'
    const m = Math.floor(timeS / 60)
    const s = Math.floor(timeS % 60)
    const ms = Math.round((timeS % 1) * 1000)
    return `${m}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`
  }

  const formatDelta = (deltaS: number) => {
    if (deltaS === 0) return '0.000s'
    const sign = deltaS > 0 ? '+' : ''
    return `${sign}${deltaS.toFixed(3)}s`
  }

  if (stints.length === 0 || !analysis) {
    return (
      <Card className="bg-slate-900/80 border-slate-800">
        <CardHeader className="pb-3 border-b border-slate-800">
          <CardTitle className="text-base font-bold text-white flex items-center justify-between">
            <span className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-cyan-400" />
              ANÁLISE DA ENGENHARIA — CARRO #{activeCar} ({driverName})
            </span>
            <Badge variant="outline" className="border-slate-700 text-slate-400 text-xs">
              Aguardando telemetria
            </Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="py-10 text-center space-y-3">
          <Gauge className="h-10 w-10 mx-auto text-slate-600 animate-pulse" />
          <p className="text-sm text-slate-400">
            Nenhum stint concluído nesta sessão para o Carro #{activeCar}.
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Assim que o piloto completar voltas no traçado, os engenheiros gerarão um relatório
            técnico com diagnóstico de acerto mecânico, balanço e comparativos de ritmo.
          </p>
          {onNavigateToSetup && (
            <Button
              size="sm"
              onClick={onNavigateToSetup}
              className="bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs mt-2"
            >
              Configurar acerto no Box
              <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          )}
        </CardContent>
      </Card>
    )
  }

  const {
    setupUsed,
    paceEvolution,
    diagnostics,
    directionalSuggestions,
    previousStintsComparison,
  } = analysis

  return (
    <Card className="bg-slate-900/90 border-slate-800 shadow-xl overflow-hidden">
      {/* CABEÇALHO DO PAINEL DE ENGENHARIA */}
      <CardHeader className="bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 pb-4 border-b border-slate-800">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Badge className="bg-cyan-500/20 text-cyan-300 border-cyan-500/40 font-mono text-xs">
                ANÁLISE DA ENGENHARIA
              </Badge>
              <Badge
                variant="outline"
                className="text-slate-300 border-slate-700 font-mono text-xs"
              >
                CARRO #{activeCar} • {driverName}
              </Badge>
              <Badge variant="outline" className="border-amber-500/40 text-amber-400 text-xs">
                {analysis.program}
              </Badge>
            </div>
            <CardTitle className="text-lg font-bold text-white mt-1.5 flex items-center gap-2">
              <Activity className="h-5 w-5 text-cyan-400" />
              Relatório Pós-Stint #{analysis.stintNumber}
            </CardTitle>
          </div>

          {/* SELETOR DE STINTS CASO HAJA MAIS DE UM */}
          {stints.length > 1 && (
            <div className="flex items-center gap-1.5 bg-slate-950/80 p-1 rounded-lg border border-slate-800">
              <span className="text-[11px] text-slate-400 px-2 font-medium">Inspecionar:</span>
              {stints.map((s, idx) => (
                <Button
                  key={s.id}
                  size="sm"
                  variant={s.id === analysis.stintId ? 'default' : 'ghost'}
                  onClick={() => setSelectedStintId(s.id)}
                  className={`h-7 px-2.5 text-xs font-mono ${
                    s.id === analysis.stintId
                      ? 'bg-cyan-600 hover:bg-cyan-500 text-white font-bold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Stint #{idx + 1}
                </Button>
              ))}
            </div>
          )}
        </div>

        {/* LEGENDA EXPLÍCITA: MEDIÇÃO REAL VS INFERÊNCIA TÉCNICA */}
        <div className="flex flex-wrap items-center gap-3 pt-2 text-[11px] text-slate-400">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            <strong className="text-emerald-300">Medição Real:</strong> tempos de volta, setores e
            desgaste físico gravados.
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-cyan-400" />
            <strong className="text-cyan-300">Inferência Técnica:</strong> adequação aerodinâmica,
            rigidez e sugestões baseadas no circuito.
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-5 space-y-6">
        {/* SEÇÃO 1: RESUMO DO STINT (SETUP USADO + PONTUAÇÃO DE BALANÇO + EVOLUÇÃO DE RITMO) */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* BLOCO 1.1: SETUP EFETIVAMENTE UTILIZADO NO STINT */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
              <span className="text-xs font-bold text-white flex items-center gap-1.5">
                <Sliders className="h-4 w-4 text-amber-400" />
                Setup Efetivamente Utilizado
              </span>
              <Badge
                variant="outline"
                className="text-[10px] border-emerald-500/40 text-emerald-400 font-mono"
              >
                Medição Real
              </Badge>
            </div>

            <div className="grid grid-cols-5 gap-1.5 text-center font-mono">
              <div className="bg-slate-900/90 border border-slate-800 p-2 rounded-lg">
                <div className="text-[10px] text-slate-400 font-sans">Asa</div>
                <div className="text-sm font-bold text-amber-400">{setupUsed.aeroWingAngle}</div>
                <div className="text-[9px] text-slate-500">nível</div>
              </div>
              <div className="bg-slate-900/90 border border-slate-800 p-2 rounded-lg">
                <div className="text-[10px] text-slate-400 font-sans">Solo</div>
                <div className="text-sm font-bold text-amber-400">{setupUsed.rideHeight}</div>
                <div className="text-[9px] text-slate-500">nível</div>
              </div>
              <div className="bg-slate-900/90 border border-slate-800 p-2 rounded-lg">
                <div className="text-[10px] text-slate-400 font-sans">Barra</div>
                <div className="text-sm font-bold text-amber-400">
                  {setupUsed.antiRollStiffness}
                </div>
                <div className="text-[9px] text-slate-500">nível</div>
              </div>
              <div className="bg-slate-900/90 border border-slate-800 p-2 rounded-lg">
                <div className="text-[10px] text-slate-400 font-sans">Câmbio</div>
                <div className="text-sm font-bold text-amber-400">{setupUsed.gearRatioBias}</div>
                <div className="text-[9px] text-slate-500">nível</div>
              </div>
              <div className="bg-slate-900/90 border border-slate-800 p-2 rounded-lg">
                <div className="text-[10px] text-slate-400 font-sans">Freio</div>
                <div className="text-sm font-bold text-amber-400">{setupUsed.brakeBias}%</div>
                <div className="text-[9px] text-slate-500">diant.</div>
              </div>
            </div>

            <p className="text-[11px] text-slate-400 italic">
              Configuração mecânica congelada durante a execução das {paceEvolution.flyingLapsCount}{' '}
              voltas rápidas.
            </p>
          </div>

          {/* BLOCO 1.2: PONTUAÇÃO REAL DE BALANÇO DO ACERTO */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
              <span className="text-xs font-bold text-white flex items-center gap-1.5">
                <Award className="h-4 w-4 text-cyan-400" />
                Balanço e Janela Técnica
              </span>
              <Badge
                variant="outline"
                className="text-[10px] border-cyan-500/40 text-cyan-400 font-mono"
              >
                Inferência Técnica
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="bg-slate-900/90 border border-slate-800 p-3 rounded-lg text-center">
                <span className="text-[10px] text-slate-400 block font-sans">
                  Adequação ao Circuito
                </span>
                <span
                  className={`text-xl font-mono font-bold ${
                    analysis.balanceScorePct >= 80
                      ? 'text-emerald-400'
                      : analysis.balanceScorePct >= 60
                        ? 'text-amber-400'
                        : 'text-rose-400'
                  }`}
                >
                  {analysis.balanceScorePct}%
                </span>
                <span className="text-[10px] text-slate-500 block mt-0.5">
                  {analysis.balanceScorePct >= 85
                    ? 'Janela Ideal'
                    : analysis.balanceScorePct >= 70
                      ? 'Acerto Bom'
                      : 'Necessita Ajustes'}
                </span>
              </div>

              <div className="bg-slate-900/90 border border-slate-800 p-3 rounded-lg text-center">
                <span className="text-[10px] text-slate-400 block font-sans">
                  Confiança do Piloto
                </span>
                <span className="text-xl font-mono font-bold text-white">
                  {analysis.driverConfidencePct ?? 50}%
                </span>
                <span className="text-[10px] text-slate-500 block mt-0.5">
                  Decifrado: {analysis.setupSweetSpotProgressPct ?? 25}%
                </span>
              </div>
            </div>

            <div className="text-[11px] text-slate-400 flex items-start gap-1.5">
              <Info className="h-3.5 w-3.5 text-cyan-400 shrink-0 mt-0.5" />
              <span>
                Avaliação de aderência aos requisitos aerodinâmicos e mecânicos de {circuit.nome}.
              </span>
            </div>
          </div>

          {/* BLOCO 1.3: TEMPO DE VOLTA E EVOLUÇÃO DENTRO DO STINT */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
              <span className="text-xs font-bold text-white flex items-center gap-1.5">
                <Gauge className="h-4 w-4 text-emerald-400" />
                Ritmo e Evolução do Stint
              </span>
              <Badge
                variant="outline"
                className="text-[10px] border-emerald-500/40 text-emerald-400 font-mono"
              >
                Medição Real
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="bg-slate-900/90 border border-slate-800 p-3 rounded-lg">
                <span className="text-[10px] text-slate-400 block">
                  Melhor Volta (V{paceEvolution.bestLapNumber})
                </span>
                <span className="text-lg font-mono font-bold text-emerald-400 block">
                  {formatLapTime(paceEvolution.bestLapS)}
                </span>
                <span className="text-[10px] text-slate-500 font-mono">
                  Média: {formatLapTime(paceEvolution.averageFlyingPaceS)}
                </span>
              </div>

              <div className="bg-slate-900/90 border border-slate-800 p-3 rounded-lg">
                <span className="text-[10px] text-slate-400 block">Evolução do Ritmo</span>
                <div className="flex items-center gap-1 mt-0.5">
                  {paceEvolution.paceEvolutionDeltaS > 0 ? (
                    <TrendingUp className="h-4 w-4 text-amber-400" />
                  ) : paceEvolution.paceEvolutionDeltaS < 0 ? (
                    <TrendingDown className="h-4 w-4 text-emerald-400" />
                  ) : null}
                  <span
                    className={`text-sm font-mono font-bold ${
                      paceEvolution.paceEvolutionDeltaS > 0.3
                        ? 'text-amber-400'
                        : paceEvolution.paceEvolutionDeltaS < 0
                          ? 'text-emerald-400'
                          : 'text-slate-300'
                    }`}
                  >
                    {formatDelta(paceEvolution.paceEvolutionDeltaS)}
                  </span>
                </div>
                <span className="text-[10px] text-slate-500 font-mono block mt-0.5">
                  Desgaste: +{paceEvolution.tyreWearDeltaPct}% (fim {paceEvolution.tyreWearFinalPct}
                  %)
                </span>
              </div>
            </div>

            <p className="text-[11px] text-slate-400">
              {paceEvolution.paceEvolutionDeltaS > 0.4
                ? 'Degradação térmica perceptível nas voltas finais do stint.'
                : paceEvolution.paceEvolutionDeltaS < -0.1
                  ? 'Ritmo estável com ganho de adaptação nas voltas consecutivas.'
                  : 'Ritmo linear com degradação controlada ao longo do stint.'}
            </p>
          </div>
        </div>

        {/* SEÇÃO 2: DIAGNÓSTICO TÉCNICO DOS 5 PARÂMETROS HOMOLOGADOS */}
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Sliders className="h-4 w-4 text-cyan-400" />
                Diagnóstico Técnico dos Parâmetros de Setup
              </h3>
              <p className="text-xs text-slate-400">
                Avaliação de engenharia para cada um dos 5 parâmetros homologados, calculada a
                partir das características do traçado.
              </p>
            </div>
            <Badge
              variant="outline"
              className="border-cyan-500/40 text-cyan-400 font-mono text-[10px]"
            >
              Inferência Técnica
            </Badge>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {diagnostics.map((diag) => {
              const isOk = diag.status === 'OTIMO'
              const isWarning = diag.status === 'ACEITAVEL'
              const isBad = diag.status === 'DESCALIBRADO'

              return (
                <div
                  key={diag.paramKey}
                  className={`p-3.5 rounded-xl border space-y-2 transition-all ${
                    isOk
                      ? 'bg-slate-950/60 border-emerald-500/40'
                      : isWarning
                        ? 'bg-slate-950/70 border-amber-500/40'
                        : 'bg-slate-950/80 border-rose-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">{diag.paramLabel}</span>
                    <Badge
                      className={`text-[10px] font-mono ${
                        isOk
                          ? 'bg-emerald-950 text-emerald-300 border-emerald-600'
                          : isWarning
                            ? 'bg-amber-950 text-amber-300 border-amber-600'
                            : 'bg-rose-950 text-rose-300 border-rose-600'
                      }`}
                    >
                      {diag.status}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">Valor atual:</span>
                    <span className="font-mono font-bold text-white">
                      {diag.currentValue} {diag.unit || ''}
                    </span>
                  </div>

                  {diag.direction && diag.direction !== 'MANTER' && (
                    <div className="flex items-center gap-1.5 text-xs">
                      {diag.direction === 'AUMENTAR' ? (
                        <ArrowUp className="h-3.5 w-3.5 text-cyan-400" />
                      ) : (
                        <ArrowDown className="h-3.5 w-3.5 text-cyan-400" />
                      )}
                      <span className="text-cyan-300 font-semibold">
                        Tendência: {diag.direction === 'AUMENTAR' ? 'Subir' : 'Reduzir'}
                      </span>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-300 leading-relaxed border-t border-slate-800/80 pt-1.5">
                    {diag.observation}
                  </p>
                </div>
              )
            })}
          </div>
        </div>

        {/* SEÇÃO 3: SUGESTÕES DIRECIONAIS PARA O PRÓXIMO TESTE */}
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Lightbulb className="h-4 w-4 text-amber-400" />
                Sugestões Direcionais para o Próximo Teste
              </h3>
              <p className="text-xs text-slate-400">
                Direções de ajuste sugeridas pelos engenheiros (sem expor o acerto ótimo exato).
              </p>
            </div>
            <Badge
              variant="outline"
              className="border-amber-500/40 text-amber-400 font-mono text-[10px]"
            >
              Recomendação Direcional
            </Badge>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {directionalSuggestions.map((sug) => (
              <div
                key={sug.id}
                className="bg-gradient-to-r from-amber-950/30 to-slate-950 border border-amber-800/50 rounded-xl p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Zap className="h-4 w-4 text-amber-400" />
                    <span className="text-xs font-bold text-white">{sug.parameterLabel}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/40 font-mono text-[10px]">
                      {sug.action}
                    </Badge>
                    <Badge
                      variant="outline"
                      className="text-[10px] text-slate-400 border-slate-700"
                    >
                      {sug.intensity}
                    </Badge>
                  </div>
                </div>

                <p className="text-xs text-slate-200 leading-relaxed">{sug.reasoning}</p>
              </div>
            ))}
          </div>
        </div>

        {/* SEÇÃO: IMPRESSÕES DO PILOTO (TL1-PNEUS-SETUP-01B2B2) */}
        {/* Renderizado abaixo do diagnóstico técnico da engenharia e acima do comparativo entre stints */}
        {analysis.driverImpressions &&
          analysis.driverImpressions.length > 0 &&
          (() => {
            const canonicalDriver = findCanonicalDriver(analysis.driverId)
            const resolvedName = canonicalDriver ? canonicalDriver.nome : driverName
            const portraitUrl = canonicalDriver?.id
              ? getDriverPortrait(canonicalDriver.id)
              : analysis.driverId
                ? getDriverPortrait(analysis.driverId)
                : null

            return (
              <div className="space-y-3" data-testid="driver-impressions-section">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-2">
                  <div className="flex items-center gap-3">
                    <div className="relative h-9 w-9 shrink-0 rounded-full overflow-hidden border border-slate-700/80 bg-slate-950 shadow-inner">
                      {portraitUrl ? (
                        <img
                          src={portraitUrl}
                          alt={resolvedName}
                          className="h-full w-full object-cover"
                          onError={(e) => {
                            e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                          }}
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-slate-900 text-slate-400">
                          <User className="h-4 w-4" />
                        </div>
                      )}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-white flex items-center gap-2">
                        <MessageSquare className="h-4 w-4 text-violet-400" />
                        IMPRESSÕES DO PILOTO
                        <span className="text-slate-400 font-normal text-xs">— {resolvedName}</span>
                      </h3>
                      <p className="text-[11px] text-slate-400">
                        Feedback subjetivo do piloto com base no comportamento do carro durante as
                        voltas do Stint #{analysis.stintNumber}.
                      </p>
                    </div>
                  </div>

                  <Badge
                    variant="outline"
                    className="border-violet-500/40 text-violet-300 font-normal text-[10px] self-start sm:self-auto"
                  >
                    Interpretação simulada a partir dos dados do stint
                  </Badge>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {analysis.driverImpressions.map((impression) => (
                    <div
                      key={impression.id}
                      className="bg-gradient-to-br from-violet-950/25 via-slate-950/80 to-slate-950 border border-violet-800/40 rounded-xl p-4 space-y-2.5 shadow-md"
                    >
                      {/* Citação direta do piloto */}
                      <div className="text-xs text-violet-100 font-medium italic leading-relaxed pl-2.5 border-l-2 border-violet-500/60">
                        {impression.driverPerspective}
                      </div>

                      {/* Observação descritiva em linguagem natural (sem códigos técnicos como rótulo) */}
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {impression.observation}
                      </p>

                      {/* Evidência de suporte coletada pelo stint */}
                      {impression.supportingEvidence && (
                        <div className="pt-2 border-t border-slate-800/80 flex items-start gap-1.5 text-[11px] text-slate-400">
                          <Info className="h-3.5 w-3.5 text-violet-400 shrink-0 mt-0.5" />
                          <span>{impression.supportingEvidence}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )
          })()}

        {/* SEÇÃO 4: COMPARATIVO COM STINTS ANTERIORES DO MESMO CARRO */}
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-400" />
                Comparativo com Stints Anteriores — Carro #{activeCar}
              </h3>
              <p className="text-xs text-slate-400">
                Evolução cronológica de acerto e ritmo entre as saídas à pista do mesmo veículo.
              </p>
            </div>
            <Badge
              variant="outline"
              className="border-slate-700 text-slate-400 font-mono text-[10px]"
            >
              {previousStintsComparison.length} comparação(ões)
            </Badge>
          </div>

          {previousStintsComparison.length === 0 ? (
            <div className="bg-slate-950/50 border border-slate-800 rounded-xl p-4 text-center text-xs text-slate-500">
              Este é o primeiro stint registrado para o Carro #{activeCar}. Execute uma nova saída à
              pista para desbloquear o comparativo entre configurações.
            </div>
          ) : (
            <div className="space-y-3">
              {previousStintsComparison.map((comp) => {
                const isFaster = comp.deltaBestLapS < 0
                const isSlower = comp.deltaBestLapS > 0

                return (
                  <div
                    key={comp.referenceStintId}
                    className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
                      <div className="flex items-center gap-2">
                        <Badge className="bg-slate-800 text-slate-200 text-xs">
                          vs Stint #{comp.referenceStintIndex}
                        </Badge>
                        <span className="text-xs text-slate-400 font-mono">
                          {comp.environmentalFactors.refCompound} →{' '}
                          {comp.environmentalFactors.currentCompound}
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <span className="text-[10px] text-slate-500 block">
                            Delta Melhor Volta
                          </span>
                          <span
                            className={`text-xs font-mono font-bold ${
                              isFaster
                                ? 'text-emerald-400'
                                : isSlower
                                  ? 'text-rose-400'
                                  : 'text-slate-300'
                            }`}
                          >
                            {formatDelta(comp.deltaBestLapS)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-500 block">
                            Delta Ritmo Médio
                          </span>
                          <span
                            className={`text-xs font-mono font-bold ${
                              comp.deltaAveragePaceS < 0
                                ? 'text-emerald-400'
                                : comp.deltaAveragePaceS > 0
                                  ? 'text-rose-400'
                                  : 'text-slate-300'
                            }`}
                          >
                            {formatDelta(comp.deltaAveragePaceS)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* ALERTA DE VALIDADE DA COMPARAÇÃO: LIMITAÇÕES DIRETAS EXPLÍCITAS */}
                    {!comp.isDirectComparisonValid ? (
                      <div className="p-2.5 rounded-lg bg-amber-950/30 border border-amber-800/40 text-xs text-amber-200 flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                        <div>
                          <strong className="block text-amber-300">
                            Atenção: Comparação direta limitada por variáveis externas
                          </strong>
                          <ul className="list-disc list-inside space-y-0.5 mt-1 text-[11px] text-amber-200/90">
                            {comp.validityNotes.map((note, nIdx) => (
                              <li key={nIdx}>{note}</li>
                            ))}
                          </ul>
                          <p className="text-[10px] text-amber-400/80 mt-1 italic">
                            O ganho ou perda de tempo não deve ser atribuído exclusivamente ao
                            acerto mecânico.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="p-2 rounded-lg bg-emerald-950/20 border border-emerald-800/30 text-xs text-emerald-300 flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        <span>
                          Comparação direta válida: mesmo composto, plano similar e condições
                          meteorológicas estáveis.
                        </span>
                      </div>
                    )}

                    {/* ALTERAÇÕES DE SETUP REALIZADAS ENTRE OS DOIS STINTS */}
                    <div className="space-y-1.5 pt-1">
                      <span className="text-[11px] font-medium text-slate-400 block">
                        Modificações no Setup desde o Stint #{comp.referenceStintIndex}:
                      </span>
                      {comp.setupDifferences.length === 0 ? (
                        <p className="text-[11px] text-slate-500 italic">
                          Nenhuma alteração nos 5 parâmetros mecânicos (acerto idêntico).
                        </p>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                          {comp.setupDifferences.map((diff) => (
                            <div
                              key={diff.paramKey}
                              className="bg-slate-900 border border-slate-800 rounded p-2 text-center text-xs font-mono"
                            >
                              <span className="text-[10px] text-slate-400 block font-sans truncate">
                                {diff.paramLabel}
                              </span>
                              <div className="font-bold text-white mt-0.5">
                                {diff.refValue} → {diff.currentValue}
                              </div>
                              <span
                                className={`text-[10px] font-bold ${
                                  diff.delta > 0 ? 'text-cyan-400' : 'text-amber-400'
                                }`}
                              >
                                {diff.delta > 0 ? `+${diff.delta}` : diff.delta}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
