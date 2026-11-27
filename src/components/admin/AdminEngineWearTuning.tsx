/**
 * APEX GP Manager 2.0 — ADM-ENGINE-WEAR-TUNING-01
 * Painel Administrativo de Calibração e Publicação de Desgaste de Motores
 */

import React, { useState, useEffect } from 'react'
import {
  Gauge,
  Sliders,
  Play,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  History,
  Info,
  Calendar,
  Flame,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Slider } from '@/components/ui/slider'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { toast } from '@/hooks/use-toast'
import {
  engineWearConfigService,
  EngineWearConfigRecord,
  CANONICAL_BASE_WEAR_PER_KM,
} from '@/services/engineWearConfigService'
import {
  executeEngineWearTestSuite,
  EngineWearTestSuiteReport,
} from '@/data/isolatedEngineWearTests'

interface AdminEngineWearTuningProps {
  onSimulateInAcceptanceTab?: (multiplier: number, report: EngineWearTestSuiteReport) => void
}

export function AdminEngineWearTuning({ onSimulateInAcceptanceTab }: AdminEngineWearTuningProps) {
  const [publishedConfig, setPublishedConfig] = useState<EngineWearConfigRecord | null>(null)
  const [history, setHistory] = useState<EngineWearConfigRecord[]>([])
  const [loading, setLoading] = useState(true)

  // Multiplicador no slider: percentual inteiro (50 a 200, default 100)
  const [sliderPct, setSliderPct] = useState<number>(100)
  const selectedMultiplier = Math.round((sliderPct / 100) * 1000) / 1000
  const effectiveWearPerKm =
    Math.round(CANONICAL_BASE_WEAR_PER_KM * selectedMultiplier * 100000) / 100000

  // Estado de simulação isolada
  const [simReport, setSimReport] = useState<EngineWearTestSuiteReport | null>(null)
  const [isSimulating, setIsSimulating] = useState(false)

  // Diálogo de confirmação de publicação
  const [publishDialogOpen, setPublishDialogOpen] = useState(false)
  const [publishNotes, setPublishNotes] = useState('')
  const [isPublishing, setIsPublishing] = useState(false)

  const loadData = async () => {
    try {
      setLoading(true)
      const current = await engineWearConfigService.getPublishedConfig(true)
      const list = await engineWearConfigService.listConfigHistory()
      setPublishedConfig(current)
      setHistory(list)
      setSliderPct(Math.round((current.multiplier ?? 1.0) * 100))
    } catch (err) {
      console.error('[AdminEngineWearTuning] Erro ao carregar configurações:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleRunSimulation = () => {
    setIsSimulating(true)
    setTimeout(() => {
      try {
        const rep = executeEngineWearTestSuite(selectedMultiplier)
        setSimReport(rep)
        if (onSimulateInAcceptanceTab) {
          onSimulateInAcceptanceTab(selectedMultiplier, rep)
        }
        toast({
          title: 'Simulação Concluída!',
          description: `Suíte ENGINE-WEAR simulada com ${(selectedMultiplier * 100).toFixed(0)}% (${effectiveWearPerKm}%/km). Regulamento publicado inalterado.`,
        })
      } catch (err) {
        toast({
          title: 'Erro na Simulação',
          description: String(err),
          variant: 'destructive',
        })
      } finally {
        setIsSimulating(false)
      }
    }, 40)
  }

  const handleConfirmPublish = async () => {
    try {
      setIsPublishing(true)
      const prevMult = publishedConfig?.multiplier ?? 1.0
      const published = await engineWearConfigService.publishConfig({
        multiplier: selectedMultiplier,
        previousMultiplier: prevMult,
        rulesetVersion: publishedConfig?.ruleset_version || '2026.1_PROVISIONAL',
        notes:
          publishNotes.trim() ||
          `Ajuste regulamentar de desgaste: ${(selectedMultiplier * 100).toFixed(0)}% (taxa efetiva ${effectiveWearPerKm}%/km). Anterior: ${(prevMult * 100).toFixed(0)}%.`,
      })

      setPublishedConfig(published)
      setPublishDialogOpen(false)
      setPublishNotes('')
      await loadData()

      toast({
        title: 'Regulamento Publicado com Sucesso!',
        description: `Novo desgaste-base de ${(selectedMultiplier * 100).toFixed(0)}% (${effectiveWearPerKm}%/km) publicado. Carreiras novas e sessões futuras consumirão este regulamento.`,
      })
    } catch (err) {
      toast({
        title: 'Falha ao Publicar Regulamento',
        description: String(err),
        variant: 'destructive',
      })
    } finally {
      setIsPublishing(false)
    }
  }

  const currentPublishedMultiplier = publishedConfig?.multiplier ?? 1.0
  const isDirty = Math.abs(currentPublishedMultiplier - selectedMultiplier) > 0.001

  return (
    <div className="rounded-xl border border-border/60 bg-card/60 p-6 backdrop-blur space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-border/40 gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-amber-400" />
            <h2 className="text-lg font-bold text-white tracking-tight">
              Regras e Balanceamento — Ajustar Desgaste dos Motores
            </h2>
            <Badge
              variant="outline"
              className="font-mono text-xs border-amber-500/40 text-amber-300"
            >
              ADM-ENGINE-WEAR-TUNING-01
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground font-mono mt-1">
            Controle do fator global de desgaste da PU sobre o modelo canônico (0,055%/km). Ajusta
            de 50% a 200% sem modificar o código.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge
            className={`font-mono text-xs px-2.5 py-1 ${
              publishedConfig?.status === 'PUBLISHED'
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                : 'bg-zinc-800 text-zinc-300'
            }`}
          >
            Vigente: {(currentPublishedMultiplier * 100).toFixed(0)}% (
            {(CANONICAL_BASE_WEAR_PER_KM * currentPublishedMultiplier).toFixed(5)}%/km)
          </Badge>
        </div>
      </div>

      {/* Grid de Controle e Comparação */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Painel do Slider / Controles */}
        <div className="lg:col-span-2 space-y-5 rounded-xl border border-border/50 bg-black/40 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Gauge className="w-4 h-4 text-primary" /> Fator de Desgaste Selecionado
            </span>
            <div className="flex items-center gap-2">
              <span className="text-2xl font-black font-mono text-white">{sliderPct}%</span>
              <span className="text-xs font-mono text-muted-foreground">
                ({selectedMultiplier.toFixed(2)}x)
              </span>
            </div>
          </div>

          {/* Slider 50% a 200% */}
          <div className="space-y-2 py-2">
            <Slider
              value={[sliderPct]}
              min={50}
              max={200}
              step={1}
              onValueChange={(val) => setSliderPct(val[0])}
              className="py-2"
            />
            <div className="flex justify-between text-[10px] font-mono text-muted-foreground">
              <span>50% (Mínimo regulamentar)</span>
              <span className="text-primary font-bold">100% (Padrão de Fábrica)</span>
              <span>200% (Dobro de desgaste)</span>
            </div>
          </div>

          {/* Atalhos Rápidos */}
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border/30">
            <span className="text-[11px] font-mono text-muted-foreground">Atalhos rápidos:</span>
            {[50, 65, 75, 100, 125, 150, 200].map((val) => (
              <Button
                key={val}
                type="button"
                variant={sliderPct === val ? 'default' : 'outline'}
                size="sm"
                onClick={() => setSliderPct(val)}
                className="h-7 px-2.5 text-xs font-mono"
              >
                {val}%
              </Button>
            ))}
          </div>

          {/* Comparativo de Referência */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-border/30 text-xs font-mono">
            <div className="p-3 rounded-lg bg-card/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Referência Canônica
              </span>
              <p className="font-bold text-white mt-1">100%</p>
              <span className="text-[11px] text-muted-foreground block">
                {CANONICAL_BASE_WEAR_PER_KM}%/km (~16,5%/GP · ~29,7%/fim de semana completo)
              </span>
            </div>

            <div className="p-3 rounded-lg bg-card/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Taxa Efetiva Selecionada
              </span>
              <p
                className={`font-bold mt-1 ${
                  selectedMultiplier < 1.0
                    ? 'text-emerald-400'
                    : selectedMultiplier > 1.0
                      ? 'text-rose-400'
                      : 'text-white'
                }`}
              >
                {effectiveWearPerKm}% por km
              </p>
              <span className="text-[11px] text-muted-foreground block">
                ~{(effectiveWearPerKm * 300).toFixed(2)}% corrida · ~
                {(effectiveWearPerKm * 539).toFixed(1)}% fim de semana
              </span>
            </div>

            <div className="p-3 rounded-lg bg-card/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Variação vs. Publicado
              </span>
              <p className={`font-bold mt-1 ${isDirty ? 'text-amber-300' : 'text-emerald-400'}`}>
                {isDirty
                  ? `${selectedMultiplier > currentPublishedMultiplier ? '+' : ''}${(
                      (selectedMultiplier - currentPublishedMultiplier) *
                      100
                    ).toFixed(1)}%`
                  : '✓ Idêntico ao publicado'}
              </p>
              <span className="text-[11px] text-muted-foreground block">
                Publicado: {(currentPublishedMultiplier * 100).toFixed(0)}%
              </span>
            </div>
          </div>

          {/* Botões de Ação: Simular vs Publicar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-border/40">
            <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 font-sans">
              <Info className="w-3.5 h-3.5 shrink-0 text-primary" />
              <span>
                Simular testa isoladamente sem gravar no backend. Publicar requer confirmação.
              </span>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              <Button
                type="button"
                variant="outline"
                onClick={handleRunSimulation}
                disabled={isSimulating}
                className="font-mono font-bold text-xs gap-1.5 flex-1 sm:flex-initial border-amber-500/40 text-amber-300 hover:bg-amber-500/10"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {isSimulating ? 'Simulando...' : 'SIMULAR AJUSTE'}
              </Button>

              <Button
                type="button"
                onClick={() => setPublishDialogOpen(true)}
                disabled={!isDirty || isPublishing}
                className="font-mono font-bold text-xs gap-1.5 flex-1 sm:flex-initial bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                PUBLICAR AJUSTE
              </Button>
            </div>
          </div>
        </div>

        {/* Card Lateral: Status Regulamentar e Histórico Recente */}
        <div className="space-y-4 rounded-xl border border-border/50 bg-black/40 p-5">
          <div className="flex items-center justify-between border-b border-border/30 pb-2">
            <span className="text-xs font-mono font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <History className="w-3.5 h-3.5" /> Histórico de Publicação
            </span>
            <Badge variant="outline" className="text-[10px] font-mono">
              {history.length} versões
            </Badge>
          </div>

          <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
            {history.length === 0 && !loading && (
              <p className="text-xs text-muted-foreground font-mono">
                Nenhum histórico registrado no backend.
              </p>
            )}

            {history.map((item) => {
              const isCurrent = item.status === 'PUBLISHED'
              return (
                <div
                  key={item.id}
                  className={`p-2.5 rounded-lg border text-xs font-mono transition-all ${
                    isCurrent
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-white'
                      : 'border-border/30 bg-black/20 text-muted-foreground'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span className="text-white">
                      {(item.multiplier * 100).toFixed(0)}%{' '}
                      <span className="text-[10px] font-normal text-muted-foreground">
                        ({item.effective_wear_per_km}%/km)
                      </span>
                    </span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] px-1 py-0 ${
                        isCurrent
                          ? 'border-emerald-400 text-emerald-300'
                          : 'border-border/40 text-muted-foreground'
                      }`}
                    >
                      {item.status}
                    </Badge>
                  </div>
                  <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
                    Por: {item.author_name || 'Admin'}
                  </p>
                  <p className="text-[9px] text-muted-foreground/70">
                    {item.published_at
                      ? new Date(item.published_at).toLocaleString('pt-BR')
                      : 'Data não informada'}
                  </p>
                  {item.notes && (
                    <p className="text-[10px] text-zinc-300 mt-1 italic line-clamp-2">
                      "{item.notes}"
                    </p>
                  )}
                </div>
              )
            })}
          </div>

          <div className="p-3 rounded-lg bg-muted/20 border border-border/30 text-[11px] text-muted-foreground space-y-1 font-sans">
            <span className="font-bold text-foreground block font-mono text-[10px] uppercase">
              Garantias Regulamentares
            </span>
            <p>• Desgaste já gravado em corridas homologadas não é recalculado.</p>
            <p>• Carreiras em andamento preservam o snapshot regulamentar da criação.</p>
            <p>• Carreiras novas assumem a configuração publicada mais recente.</p>
          </div>
        </div>
      </div>

      {/* Resultado da Simulação Isolada (quando executada) */}
      {simReport && (
        <div className="space-y-4 pt-4 border-t border-border/40">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                <span className="text-sm font-bold font-mono text-white">
                  Simulação Isolada Concluída: {(simReport.multiplierApplied * 100).toFixed(0)}% (
                  {simReport.effectiveWearPerKm}%/km)
                </span>
                <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/40 text-[10px]">
                  Sem Impacto em Carreiras
                </Badge>
              </div>
              <p className="text-xs text-amber-200/80 font-mono mt-1">
                24 cenários simulados sequencialmente (1, 3, 5 e 6 fins de semana · GP Convencional
                e Sprint · Posturas Conservadora, Equilibrada e Agressiva).
              </p>
            </div>
            <div className="text-right font-mono text-xs">
              <span className="font-bold text-white">
                {simReport.checksPassed} / {simReport.totalChecks} Verificações Aprovadas
              </span>
              <span className="block text-[10px] text-amber-300/80">
                Determinismo: {simReport.determinismVerified ? '100% Reprodutível' : 'Falha'}
              </span>
            </div>
          </div>

          {/* Projeção de Temporada de 24 Etapas */}
          {simReport.seasonProjection && (
            <div className="p-4 rounded-xl border border-border/50 bg-black/50 space-y-3 font-mono">
              <span className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                <Calendar className="w-4 h-4" /> Projeção Oficial da Temporada de 24 Etapas (18 GPs
                Convencionais + 6 Finais de Semana com Sprint)
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                {/* Postura Conservadora */}
                <div className="p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/20 space-y-1">
                  <span className="text-[10px] uppercase font-bold text-emerald-400 block">
                    Postura Conservadora
                  </span>
                  <div className="flex items-baseline justify-between pt-1">
                    <span className="text-muted-foreground text-[11px]">Unidades Necessárias:</span>
                    <span className="text-lg font-black text-white">
                      {simReport.seasonProjection.estimatedUnitsNeeded.conservadora} PUs
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-muted-foreground text-[11px]">Vida Média / PU:</span>
                    <span className="font-bold text-emerald-300">
                      ~{simReport.seasonProjection.averageUnitLifespanWeekends.conservadora} GPs
                    </span>
                  </div>
                </div>

                {/* Postura Equilibrada */}
                <div className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/20 space-y-1">
                  <span className="text-[10px] uppercase font-bold text-amber-400 block">
                    Postura Equilibrada (Padrão)
                  </span>
                  <div className="flex items-baseline justify-between pt-1">
                    <span className="text-muted-foreground text-[11px]">Unidades Necessárias:</span>
                    <span className="text-lg font-black text-white">
                      {simReport.seasonProjection.estimatedUnitsNeeded.equilibrada} PUs
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-muted-foreground text-[11px]">Vida Média / PU:</span>
                    <span className="font-bold text-amber-300">
                      ~{simReport.seasonProjection.averageUnitLifespanWeekends.equilibrada} GPs
                    </span>
                  </div>
                </div>

                {/* Postura Agressiva */}
                <div className="p-3 rounded-lg bg-rose-500/5 border border-rose-500/20 space-y-1">
                  <span className="text-[10px] uppercase font-bold text-rose-400 block">
                    Postura Agressiva
                  </span>
                  <div className="flex items-baseline justify-between pt-1">
                    <span className="text-muted-foreground text-[11px]">Unidades Necessárias:</span>
                    <span className="text-lg font-black text-white">
                      {simReport.seasonProjection.estimatedUnitsNeeded.agressiva} PUs
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-muted-foreground text-[11px]">Vida Média / PU:</span>
                    <span className="font-bold text-rose-300">
                      ~{simReport.seasonProjection.averageUnitLifespanWeekends.agressiva} GPs
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Amostra Comparativa dos Cenários da Simulação (1, 3, 5 e 6 fins de semana) */}
          <div className="rounded-xl border border-border/40 overflow-hidden bg-black/40 font-mono text-xs">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold uppercase tracking-wider text-slate-200">
                Resultado Detalhado por Fim de Semana (1, 3, 5 e 6 Eventos com Fator{' '}
                {(simReport.multiplierApplied * 100).toFixed(0)}%)
              </span>
              <span className="text-[10px] text-muted-foreground">
                Taxa de referência: {simReport.effectiveWearPerKm}%/km
              </span>
            </div>

            <div className="overflow-x-auto max-h-[360px]">
              <table className="w-full text-left text-[11px] border-collapse">
                <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5">Formato</th>
                    <th className="p-2.5">Postura</th>
                    <th className="p-2.5 text-center">Fins de Semana</th>
                    <th className="p-2.5 text-right">Km Total</th>
                    <th className="p-2.5 text-right">Desgaste Acumulado</th>
                    <th className="p-2.5 text-right">Condição Final</th>
                    <th className="p-2.5">Classificação Risco</th>
                    <th className="p-2.5">Perda de Potência</th>
                    <th className="p-2.5 text-center">Entrada em Crítico</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {simReport.scenarios.map((sc, idx) => {
                    const isSprint = sc.weekendType === 'SPRINT'
                    return (
                      <tr
                        key={idx}
                        className={`hover:bg-muted/20 transition-colors ${
                          sc.targetWeekends === 6 ? 'bg-blue-500/5' : ''
                        }`}
                      >
                        <td className="p-2.5 font-bold">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] ${
                              isSprint
                                ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                                : 'bg-slate-500/20 text-slate-300 border border-slate-500/30'
                            }`}
                          >
                            {isSprint ? 'Sprint' : 'Convencional'}
                          </span>
                        </td>
                        <td className="p-2.5 font-bold">
                          <span
                            className={
                              sc.posture === 'Agressiva'
                                ? 'text-rose-400'
                                : sc.posture === 'Conservadora'
                                  ? 'text-emerald-400'
                                  : 'text-amber-300'
                            }
                          >
                            {sc.posture}
                          </span>
                        </td>
                        <td className="p-2.5 text-center font-bold text-foreground">
                          {sc.targetWeekends} {sc.targetWeekends === 1 ? 'evento' : 'eventos'}
                        </td>
                        <td className="p-2.5 text-right font-bold text-foreground">
                          {sc.totalKm.toLocaleString('pt-BR')} km
                        </td>
                        <td className="p-2.5 text-right font-bold text-rose-400">
                          -{sc.totalWearPct}%
                        </td>
                        <td className="p-2.5 text-right font-bold">
                          <span
                            className={
                              sc.finalConditionPct > 70
                                ? 'text-emerald-400'
                                : sc.finalConditionPct > 40
                                  ? 'text-amber-400'
                                  : 'text-rose-400'
                            }
                          >
                            {sc.finalConditionPct}%
                          </span>
                        </td>
                        <td className="p-2.5">
                          <span className="text-[10px] font-bold text-zinc-300">
                            {sc.reliabilityLabel}
                          </span>
                        </td>
                        <td
                          className="p-2.5 text-[10px] text-muted-foreground max-w-[200px] truncate"
                          title={sc.powerLossEstimate}
                        >
                          {sc.powerLossEstimate}
                        </td>
                        <td className="p-2.5 text-center text-[10px]">
                          {sc.criticalEnteredWeekend ? (
                            <span className="text-rose-400 font-bold">
                              GP {sc.criticalEnteredWeekend}
                            </span>
                          ) : (
                            <span className="text-emerald-400 font-bold">—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Diálogo de Confirmação de Publicação */}
      <Dialog open={publishDialogOpen} onOpenChange={setPublishDialogOpen}>
        <DialogContent className="sm:max-w-md bg-zinc-950 border-border text-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-white">
              <AlertTriangle className="w-5 h-5 text-amber-400" /> Confirmar Publicação de Ajuste
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground font-mono">
              Esta ação homologa um novo regulamento esportivo de desgaste de motores no Skip Cloud.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 font-mono text-xs">
            <div className="p-3 rounded-lg bg-black/50 border border-border/40 space-y-2">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Multiplicador Anterior:</span>
                <span className="font-bold text-zinc-300">
                  {(currentPublishedMultiplier * 100).toFixed(0)}% (
                  {(CANONICAL_BASE_WEAR_PER_KM * currentPublishedMultiplier).toFixed(5)}%/km)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Novo Multiplicador:</span>
                <span className="font-bold text-emerald-400 text-sm">
                  {(selectedMultiplier * 100).toFixed(0)}% ({effectiveWearPerKm}%/km)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Versão do Regulamento:</span>
                <span className="font-bold text-white">
                  {publishedConfig?.ruleset_version || '2026.1_PROVISIONAL'}
                </span>
              </div>
            </div>

            <div className="space-y-1.5 font-sans">
              <label className="text-xs font-mono text-muted-foreground">
                Justificativa / Notas da Homologação (opcional):
              </label>
              <Input
                placeholder="Ex.: Calibração de durabilidade para maior longevidade das unidades."
                value={publishNotes}
                onChange={(e) => setPublishNotes(e.target.value)}
                className="bg-black/40 border-border/60 text-xs font-mono"
              />
            </div>

            <p className="text-[11px] text-amber-300/90 font-sans">
              Apenas novas sessões e carreiras criadas a partir de agora adotarão esta taxa. Sessões
              anteriores já homologadas e o histórico financeiro permanecem intocados.
            </p>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPublishDialogOpen(false)}
              disabled={isPublishing}
              className="text-xs font-mono"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleConfirmPublish}
              disabled={isPublishing}
              className="text-xs font-mono font-bold bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {isPublishing ? 'Publicando...' : 'Confirmar e Publicar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
