// src/components/season/Season2027StandingsIdentityRepairPanel.tsx
// SEASON-2027-STANDINGS-IDENTITY-REPAIR-V2 — Painel de visualização e aplicação manual
// do repair de identidade canônica dos standings 2027.

import React, { useState } from 'react'
import { ShieldCheck, RefreshCw, AlertCircle, CheckCircle2, Trophy, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import type { CareerRecord } from '@/services/career'
import type { SeasonRecord } from '@/services/teamManagement'
import {
  buildStandingsIdentityRepairPreview,
  applyStandingsIdentityRepair,
  type StandingsIdentityRepairPreview,
  type StandingsIdentityRepairResult,
} from '@/services/season2027StandingsIdentityRepair'

interface Season2027StandingsIdentityRepairPanelProps {
  career: CareerRecord
  season: SeasonRecord
  onApplied?: () => void | Promise<void>
}

export const Season2027StandingsIdentityRepairPanel: React.FC<
  Season2027StandingsIdentityRepairPanelProps
> = ({ career, season, onApplied }) => {
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<StandingsIdentityRepairPreview | null>(null)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [applying, setApplying] = useState(false)
  const [result, setResult] = useState<StandingsIdentityRepairResult | null>(null)

  const openPreview = async () => {
    setOpen(true)
    setLoadingPreview(true)
    try {
      const p = await buildStandingsIdentityRepairPreview(career)
      setPreview(p)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Falha ao gerar prévia do repair de identidade',
      )
      setOpen(false)
    } finally {
      setLoadingPreview(false)
    }
  }

  const handleApply = async () => {
    if (!preview) return
    setApplying(true)
    try {
      const res = await applyStandingsIdentityRepair(career)
      setResult(res)
      toast.success(
        res.alreadyApplied
          ? 'Repair V2 já havia sido aplicado — nada foi duplicado.'
          : 'Identidade canônica dos standings 2027 reparada com sucesso!',
      )
      if (onApplied) await onApplied()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao aplicar o repair')
    } finally {
      setApplying(false)
    }
  }

  return (
    <div className="rounded-2xl border border-border/50 bg-card/40 p-5 backdrop-blur space-y-3">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-primary/15 border border-primary/30">
            <ShieldCheck className="w-5 h-5 text-primary" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-bold">Identidade Canônica da Classificação {season.year}</h3>
              <Badge
                variant="outline"
                className="font-mono text-[10px] text-primary border-primary/40"
              >
                SIR-V2
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground max-w-xl mt-0.5">
              Reconstrói pilotos e construtores por identidade canônica oficial (ex.: Toyota/TOY em
              vez de team_0019/TEA). Descarta linhas fantasma sem driverId e preserva pontos
              legítimos.
            </p>
          </div>
        </div>
        <Button
          onClick={openPreview}
          variant="outline"
          className="font-bold border-primary/40 hover:bg-primary/10"
        >
          <RefreshCw className="w-4 h-4 mr-2 text-primary" />
          Auditar & Reparar
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-primary" />
              Auditoria de Identidade dos Standings {season.year}
            </DialogTitle>
            <DialogDescription>
              Ajuste de nomes e códigos conforme coleções oficiais e contratos ativos de{' '}
              {season.year}.
            </DialogDescription>
          </DialogHeader>

          {loadingPreview && (
            <div className="py-12 text-center text-sm text-muted-foreground font-mono">
              Carregando dados canônicos da temporada {season.year}...
            </div>
          )}

          {preview && (
            <div className="space-y-4 py-2 text-xs font-mono">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-xl border border-border/40 bg-card/30">
                  <span className="text-muted-foreground flex items-center gap-1.5 font-bold mb-1">
                    <Users className="w-3.5 h-3.5 text-primary" /> Pilotos Canônicos
                  </span>
                  <div className="text-base font-extrabold text-foreground">
                    {preview.driversStandings.length} pilotos
                  </div>
                  <span className="text-[10px] text-muted-foreground">
                    {preview.driversToRebuild.length} reconstruído(s)
                  </span>
                </div>
                <div className="p-3 rounded-xl border border-border/40 bg-card/30">
                  <span className="text-muted-foreground flex items-center gap-1.5 font-bold mb-1">
                    <Trophy className="w-3.5 h-3.5 text-amber-400" /> Construtores Canônicos
                  </span>
                  <div className="text-base font-extrabold text-foreground">
                    {preview.constructorsStandings.length} equipes
                  </div>
                  <span className="text-[10px] text-muted-foreground">
                    {preview.teamsToRebuild.length} reconstruído(s)
                  </span>
                </div>
              </div>

              {preview.driversToRebuild.length > 0 && (
                <div className="space-y-1.5">
                  <span className="font-bold text-foreground">Pilotos a Reconstruir:</span>
                  <div className="space-y-1 max-h-32 overflow-y-auto border border-border/30 rounded-lg p-2 bg-black/30">
                    {preview.driversToRebuild.map((f, i) => (
                      <div key={i} className="flex justify-between items-center text-[11px]">
                        <span className="text-red-400 line-through">
                          {f.currentName || '(vazio)'}
                        </span>
                        <span className="text-emerald-400 font-bold">→ {f.resolvedName}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {preview.teamsToRebuild.length > 0 && (
                <div className="space-y-1.5">
                  <span className="font-bold text-foreground">Construtores a Reconstruir:</span>
                  <div className="space-y-1 max-h-32 overflow-y-auto border border-border/30 rounded-lg p-2 bg-black/30">
                    {preview.teamsToRebuild.map((f, i) => (
                      <div key={i} className="flex justify-between items-center text-[11px]">
                        <span className="text-red-400 line-through">
                          {f.currentName} ({f.currentCode})
                        </span>
                        <span className="text-emerald-400 font-bold">
                          → {f.resolvedName} ({f.resolvedCode})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {preview.unresolved.length > 0 && (
                <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300 space-y-1 text-[11px]">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertCircle className="w-3.5 h-3.5" />
                    Observações de Auditoria:
                  </div>
                  {preview.unresolved.map((u, i) => (
                    <div key={i}>
                      · [{u.kind}] {u.id}: {u.reason}
                    </div>
                  ))}
                </div>
              )}

              {result && (
                <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Repair aplicado com sucesso ({result.driversRebuilt} pilotos e{' '}
                    {result.teamsRebuilt} equipes canônicos). Recibo gravado.
                  </span>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Fechar
            </Button>
            {preview && !result && (
              <Button
                onClick={handleApply}
                disabled={applying || preview.blocked}
                className="font-bold"
              >
                {applying ? 'Aplicando...' : 'Aplicar Repair Canônico'}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
