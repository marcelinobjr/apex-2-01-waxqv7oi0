/**
 * APEX GP Manager 2.0 — ADM-COMPONENT-WEAR-TUNING-01
 * Painel Administrativo de Calibração e Publicação de Desgaste de Assoalho e Difusor
 * Segue estritamente o padrão de AdminEngineWearTuning
 */

import React, { useState, useEffect } from 'react'
import {
  Wind,
  Sliders,
  Play,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  History,
  Info,
  Layers,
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
  aeroWearConfigService,
  AeroWearConfigRecord,
  CANONICAL_BASE_AERO_WEAR_PER_KM,
} from '@/services/aeroWearConfigService'
import { executeAeroWearSimulation, AeroWearSimulationReport } from '@/data/isolatedAeroWearTests'

export function AdminAeroWearTuning() {
  const [publishedConfig, setPublishedConfig] = useState<AeroWearConfigRecord | null>(null)
  const [history, setHistory] = useState<AeroWearConfigRecord[]>([])
  const [loading, setLoading] = useState(true)

  // Multiplicador no slider: percentual inteiro (50 a 200, default 100)
  const [sliderPct, setSliderPct] = useState<number>(100)
  const selectedMultiplier = Math.round((sliderPct / 100) * 1000) / 1000
  const effectiveFloorWearPerKm =
    Math.round(CANONICAL_BASE_AERO_WEAR_PER_KM.floor * selectedMultiplier * 100000) / 100000
  const effectiveDiffuserWearPerKm =
    Math.round(CANONICAL_BASE_AERO_WEAR_PER_KM.diffuser * selectedMultiplier * 100000) / 100000

  // Campo de quilometragem personalizada para simulação
  const [customKm, setCustomKm] = useState<number>(305)

  // Estado de simulação isolada
  const [simReport, setSimReport] = useState<AeroWearSimulationReport | null>(null)
  const [isSimulating, setIsSimulating] = useState(false)

  // Diálogo de confirmação de publicação
  const [publishDialogOpen, setPublishDialogOpen] = useState(false)
  const [publishNotes, setPublishNotes] = useState('')
  const [isPublishing, setIsPublishing] = useState(false)

  const loadData = async () => {
    try {
      setLoading(true)
      const current = await aeroWearConfigService.getPublishedConfig(true)
      const list = await aeroWearConfigService.listConfigHistory()
      setPublishedConfig(current)
      setHistory(list)
      setSliderPct(Math.round((current.multiplier ?? 1.0) * 100))
    } catch (err) {
      console.error('[AdminAeroWearTuning] Erro ao carregar configurações de aero:', err)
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
        const rep = executeAeroWearSimulation(selectedMultiplier, customKm)
        setSimReport(rep)
        toast({
          title: 'Simulação Aero Concluída!',
          description: `Simulação concluída com ${(selectedMultiplier * 100).toFixed(0)}% (Assoalho ${effectiveFloorWearPerKm}%/km · Difusor ${effectiveDiffuserWearPerKm}%/km). Regulamento publicado inalterado.`,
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
      const published = await aeroWearConfigService.publishConfig({
        multiplier: selectedMultiplier,
        previousMultiplier: prevMult,
        rulesetVersion: publishedConfig?.ruleset_version || '2026.1_PROVISIONAL',
        notes:
          publishNotes.trim() ||
          `Ajuste regulamentar de desgaste aero: ${(selectedMultiplier * 100).toFixed(0)}% (Assoalho ${effectiveFloorWearPerKm}%/km, Difusor ${effectiveDiffuserWearPerKm}%/km). Anterior: ${(prevMult * 100).toFixed(0)}%.`,
      })

      setPublishedConfig(published)
      setPublishDialogOpen(false)
      setPublishNotes('')
      await loadData()

      toast({
        title: 'Regulamento de Assoalho e Difusor Publicado!',
        description: `Novo desgaste de ${(selectedMultiplier * 100).toFixed(0)}% (Assoalho ${effectiveFloorWearPerKm}%/km · Difusor ${effectiveDiffuserWearPerKm}%/km) publicado. Carreiras novas e sessões futuras consumirão este regulamento.`,
      })
    } catch (err) {
      toast({
        title: 'Falha ao Publicar Regulamento Aero',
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
            <Wind className="w-5 h-5 text-sky-400" />
            <h2 className="text-lg font-bold text-white tracking-tight">
              AJUSTAR DESGASTE — ASSOALHO E DIFUSOR
            </h2>
            <Badge variant="outline" className="font-mono text-xs border-sky-500/40 text-sky-300">
              ADM-COMPONENT-WEAR-TUNING-01
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground font-mono mt-1">
            Controle do multiplicador global de desgaste físico de Assoalho e Difusor sobre as taxas
            canônicas (0,022%/km e 0,020%/km). Ajusta de 50% a 200% sem modificar o código.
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
            Vigente: {(currentPublishedMultiplier * 100).toFixed(0)}% (Ass:{' '}
            {(CANONICAL_BASE_AERO_WEAR_PER_KM.floor * currentPublishedMultiplier).toFixed(4)}%/km ·
            Dif:{' '}
            {(CANONICAL_BASE_AERO_WEAR_PER_KM.diffuser * currentPublishedMultiplier).toFixed(4)}
            %/km)
          </Badge>
        </div>
      </div>

      {/* Grid de Controle e Comparação */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Painel do Slider / Controles */}
        <div className="lg:col-span-2 space-y-5 rounded-xl border border-border/50 bg-black/40 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Sliders className="w-4 h-4 text-sky-400" /> Multiplicador Selecionado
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
              <span className="text-sky-400 font-bold">100% (Padrão de Fábrica)</span>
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
                className={`h-7 px-2.5 text-xs font-mono ${
                  sliderPct === val ? 'bg-sky-600 hover:bg-sky-500 text-white' : ''
                }`}
              >
                {val}%
              </Button>
            ))}
          </div>

          {/* Comparativo de Referência: Assoalho e Difusor */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-border/30 text-xs font-mono">
            <div className="p-3 rounded-lg bg-card/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Taxas Canônicas (100%)
              </span>
              <p className="font-bold text-white mt-1">100% de Fábrica</p>
              <span className="text-[11px] text-muted-foreground block mt-0.5">
                Assoalho: 0,022%/km (~6,7%/GP)
              </span>
              <span className="text-[11px] text-muted-foreground block">
                Difusor: 0,020%/km (~6,1%/GP)
              </span>
            </div>

            <div className="p-3 rounded-lg bg-card/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Taxas Efetivas Selecionadas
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
                {(selectedMultiplier * 100).toFixed(0)}% Efetivo
              </p>
              <span className="text-[11px] text-sky-300 block mt-0.5">
                Assoalho: {effectiveFloorWearPerKm}%/km (~
                {(effectiveFloorWearPerKm * 305).toFixed(2)}%/GP)
              </span>
              <span className="text-[11px] text-sky-300 block">
                Difusor: {effectiveDiffuserWearPerKm}%/km (~
                {(effectiveDiffuserWearPerKm * 305).toFixed(2)}%/GP)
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
              <span className="text-[11px] text-muted-foreground block mt-0.5">
                Publicado: {(currentPublishedMultiplier * 100).toFixed(0)}%
              </span>
            </div>
          </div>

          {/* Campo de Simulação por Km */}
          <div className="flex items-center gap-3 pt-3 border-t border-border/30">
            <span className="text-xs font-mono text-muted-foreground whitespace-nowrap">
              Distância para simulação determinística:
            </span>
            <div className="flex items-center gap-1.5">
              <Input
                type="number"
                min={1}
                max={2000}
                value={customKm}
                onChange={(e) => setCustomKm(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className="w-24 text-center font-mono font-bold text-xs bg-black/60 border-border/50 h-7"
              />
              <span className="text-xs font-mono text-muted-foreground">km</span>
            </div>
            <div className="flex gap-1.5 ml-auto">
              {[100, 305, 539, 597].map((kmVal) => (
                <Button
                  key={kmVal}
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCustomKm(kmVal)}
                  className="h-6 px-1.5 text-[10px] font-mono text-muted-foreground hover:text-white"
                >
                  {kmVal}km
                </Button>
              ))}
            </div>
          </div>

          {/* Botões de Ação: Simular vs Publicar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-border/40">
            <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 font-sans">
              <Info className="w-3.5 h-3.5 shrink-0 text-sky-400" />
              <span>
                Simular testa o desgaste de forma isolada sem alterar o banco. Publicar exige
                confirmação administrativa.
              </span>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              <Button
                type="button"
                variant="outline"
                onClick={handleRunSimulation}
                disabled={isSimulating}
                className="font-mono font-bold text-xs gap-1.5 flex-1 sm:flex-initial border-sky-500/40 text-sky-300 hover:bg-sky-500/10"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {isSimulating ? 'Simulando...' : 'SIMULAR AJUSTE'}
              </Button>

              <Button
                type="button"
                onClick={() => setPublishDialogOpen(true)}
                disabled={!isDirty || isPublishing}
                className="font-mono font-bold text-xs gap-1.5 flex-1 sm:flex-initial bg-sky-600 hover:bg-sky-500 text-white"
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
              <History className="w-3.5 h-3.5 text-sky-400" /> Histórico de Publicação
            </span>
            <Badge variant="outline" className="text-[10px] font-mono">
              {history.length} versões
            </Badge>
          </div>

          <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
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
                      ? 'border-sky-500/40 bg-sky-500/10 text-white'
                      : 'border-border/30 bg-black/20 text-muted-foreground'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span className="text-white">
                      {(item.multiplier * 100).toFixed(0)}%{' '}
                      <span className="text-[10px] font-normal text-muted-foreground">
                        (Ass: {item.effective_floor_wear_per_km}% · Dif:{' '}
                        {item.effective_diffuser_wear_per_km}%)
                      </span>
                    </span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] px-1 py-0 ${
                        isCurrent
                          ? 'border-sky-400 text-sky-300'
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
          <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-200 gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                <span className="text-sm font-bold font-mono text-white">
                  Simulação Isolada Concluída: {(simReport.multiplierApplied * 100).toFixed(0)}% (
                  Assoalho {simReport.effectiveFloorWearPerKm}%/km · Difusor{' '}
                  {simReport.effectiveDiffuserWearPerKm}%/km)
                </span>
                <Badge className="bg-sky-500/20 text-sky-300 border-sky-500/40 text-[10px]">
                  Sem Impacto em Carreiras
                </Badge>
              </div>
              <p className="text-xs text-sky-200/80 font-mono mt-1">
                6 cenários esportivos canônicos simulados deterministamente (GP, Sprint, TLs,
                Classificação e Fim de Semana Completo).
              </p>
            </div>
            <div className="text-right font-mono text-xs">
              <span className="font-bold text-white">
                {simReport.checksPassed} / {simReport.totalChecks} Verificações Aprovadas
              </span>
              <span className="block text-[10px] text-sky-300/80">
                Determinismo: {simReport.determinismVerified ? '100% Reprodutível' : 'Falha'}
              </span>
            </div>
          </div>

          {/* Destaque para o Cenário Personalizado */}
          {simReport.customDistanceResult && (
            <div className="p-4 rounded-xl border border-border/50 bg-black/50 space-y-2 font-mono">
              <span className="text-xs font-bold uppercase tracking-wider text-sky-400 flex items-center gap-1.5">
                <Layers className="w-4 h-4" /> Desgaste Previsto para Distância de{' '}
                {simReport.customDistanceResult.customKm} km
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="p-3 rounded-lg bg-sky-500/5 border border-sky-500/20 space-y-1">
                  <span className="text-[10px] uppercase font-bold text-sky-300 block">
                    Assoalho Venturi ({simReport.effectiveFloorWearPerKm}%/km)
                  </span>
                  <div className="flex items-baseline justify-between pt-1">
                    <span className="text-muted-foreground text-[11px]">Consumo Previsto:</span>
                    <span className="text-lg font-black text-rose-400">
                      -{simReport.customDistanceResult.floorWearPct}%
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-muted-foreground text-[11px]">
                      Condição Final (de 100%):
                    </span>
                    <span className="font-bold text-white">
                      {simReport.customDistanceResult.floorFinalConditionPct}%
                    </span>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-sky-500/5 border border-sky-500/20 space-y-1">
                  <span className="text-[10px] uppercase font-bold text-sky-300 block">
                    Difusor Traseiro ({simReport.effectiveDiffuserWearPerKm}%/km)
                  </span>
                  <div className="flex items-baseline justify-between pt-1">
                    <span className="text-muted-foreground text-[11px]">Consumo Previsto:</span>
                    <span className="text-lg font-black text-rose-400">
                      -{simReport.customDistanceResult.diffuserWearPct}%
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-muted-foreground text-[11px]">
                      Condição Final (de 100%):
                    </span>
                    <span className="font-bold text-white">
                      {simReport.customDistanceResult.diffuserFinalConditionPct}%
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tabela dos Cenários Canônicos */}
          <div className="rounded-xl border border-border/40 overflow-hidden bg-black/40 font-mono text-xs">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold uppercase tracking-wider text-slate-200">
                Matriz de Desgaste por Sessão Oficial (Fator{' '}
                {(simReport.multiplierApplied * 100).toFixed(0)}%)
              </span>
              <span className="text-[10px] text-muted-foreground">
                Assoalho: {simReport.effectiveFloorWearPerKm}%/km · Difusor:{' '}
                {simReport.effectiveDiffuserWearPerKm}%/km
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] border-collapse">
                <thead className="bg-muted/40 text-muted-foreground border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5">Sessão / Formato</th>
                    <th className="p-2.5 text-center">Voltas Ref.</th>
                    <th className="p-2.5 text-right">Km Nominal</th>
                    <th className="p-2.5 text-right text-sky-300">Desgaste Assoalho</th>
                    <th className="p-2.5 text-right">Cond. Final Assoalho</th>
                    <th className="p-2.5 text-right text-sky-300">Desgaste Difusor</th>
                    <th className="p-2.5 text-right">Cond. Final Difusor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {simReport.scenarios.map((sc, idx) => (
                    <tr key={idx} className="hover:bg-muted/20 transition-colors">
                      <td className="p-2.5 font-bold text-white">{sc.sessionType}</td>
                      <td className="p-2.5 text-center text-muted-foreground">{sc.laps}v</td>
                      <td className="p-2.5 text-right text-foreground font-bold">
                        {sc.distanceKm.toLocaleString('pt-BR')} km
                      </td>
                      <td className="p-2.5 text-right font-bold text-rose-400">
                        -{sc.floorWearDeltaPct}%
                      </td>
                      <td className="p-2.5 text-right font-bold text-white">
                        {sc.floorFinalConditionPct}%
                      </td>
                      <td className="p-2.5 text-right font-bold text-rose-400">
                        -{sc.diffuserWearDeltaPct}%
                      </td>
                      <td className="p-2.5 text-right font-bold text-white">
                        {sc.diffuserFinalConditionPct}%
                      </td>
                    </tr>
                  ))}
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
              <AlertTriangle className="w-5 h-5 text-sky-400" /> Confirmar Publicação — Assoalho e
              Difusor
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground font-mono">
              Esta ação homologa um novo regulamento esportivo de desgaste aerodinâmico no Skip
              Cloud.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 font-mono text-xs">
            <div className="p-3 rounded-lg bg-black/50 border border-border/40 space-y-2">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Multiplicador Anterior:</span>
                <span className="font-bold text-zinc-300">
                  {(currentPublishedMultiplier * 100).toFixed(0)}%
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Novo Multiplicador:</span>
                <span className="font-bold text-emerald-400 text-sm">
                  {(selectedMultiplier * 100).toFixed(0)}%
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Taxa Assoalho:</span>
                <span className="font-bold text-sky-300">
                  {effectiveFloorWearPerKm}%/km (era{' '}
                  {(CANONICAL_BASE_AERO_WEAR_PER_KM.floor * currentPublishedMultiplier).toFixed(4)}
                  %)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Taxa Difusor:</span>
                <span className="font-bold text-sky-300">
                  {effectiveDiffuserWearPerKm}%/km (era{' '}
                  {(CANONICAL_BASE_AERO_WEAR_PER_KM.diffuser * currentPublishedMultiplier).toFixed(
                    4,
                  )}
                  %)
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
                placeholder="Ex.: Calibração de durabilidade do assoalho e difusor."
                value={publishNotes}
                onChange={(e) => setPublishNotes(e.target.value)}
                className="bg-black/40 border-border/60 text-xs font-mono"
              />
            </div>

            <p className="text-[11px] text-amber-300/90 font-sans">
              Apenas novas sessões e carreiras criadas a partir de agora adotarão esta taxa. Sessões
              anteriores já homologadas e o histórico de uso de peças permanecem intocados.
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
              className="text-xs font-mono font-bold bg-sky-600 hover:bg-sky-500 text-white gap-1.5"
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
