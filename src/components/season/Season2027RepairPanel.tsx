// src/components/season/Season2027RepairPanel.tsx
// SEASON-2027-REPAIR-01 — Painel de recomposição controlada da temporada 2027 já criada.
// Mostra prévia 2026 → 2027 por equipe, decisão de manter/substituir a última equipe de 2026
// e aplica o repair de forma idempotente (recibo SEASON_2027_REPAIR_{careerId}).

import React, { useMemo, useState } from 'react'
import { Wrench, ArrowRight, CheckCircle2, ShieldCheck, AlertTriangle } from 'lucide-react'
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
  applySeason2027Repair,
  buildSeason2027RepairPreview,
  listReplacementCandidates,
  type RepairPreview,
  type ReplacementCandidateInfo,
} from '@/services/season2027RepairService'

interface Season2027RepairPanelProps {
  career: CareerRecord
  season: SeasonRecord
  onApplied?: () => void | Promise<void>
}

function formatUsd(v: number): string {
  return `US$ ${(v / 1_000_000).toFixed(1)}M`
}

export const Season2027RepairPanel: React.FC<Season2027RepairPanelProps> = ({
  career,
  season,
  onApplied,
}) => {
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<RepairPreview | null>(null)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [applying, setApplying] = useState(false)
  const [mode, setMode] = useState<'KEEP' | 'REPLACE'>('KEEP')
  const [replacementTeamId, setReplacementTeamId] = useState<string | null>(null)
  const [applied, setApplied] = useState<{
    receiptId?: string
    moves: number
    warnings: string[]
    alreadyApplied: boolean
  } | null>(null)

  const candidates: ReplacementCandidateInfo[] = useMemo(
    () =>
      preview ? preview.candidates : listReplacementCandidates(career.teams_config_frozen ?? []),
    [preview, career.teams_config_frozen],
  )

  const openPreview = async () => {
    setOpen(true)
    setLoadingPreview(true)
    try {
      const p = await buildSeason2027RepairPreview(career, season, { mode, replacementTeamId })
      setPreview(p)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao gerar prévia do repair')
      setOpen(false)
    } finally {
      setLoadingPreview(false)
    }
  }

  const handleApply = async () => {
    if (!preview) return
    if (mode === 'REPLACE' && !replacementTeamId) {
      toast.error('Selecione a equipe candidata para substituir a última colocada.')
      return
    }
    setApplying(true)
    try {
      const res = await applySeason2027Repair(career, season, { mode, replacementTeamId })
      setApplied({
        receiptId: res.receiptId,
        moves: res.moves.length,
        warnings: res.warnings,
        alreadyApplied: res.alreadyApplied,
      })
      toast.success(
        res.alreadyApplied
          ? 'Repair já havia sido aplicado — nada foi duplicado.'
          : 'Recomposição da temporada 2027 aplicada com sucesso!',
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
          <div className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30">
            <Wrench className="w-5 h-5 text-amber-400" />
          </div>
          <div>
            <h3 className="font-bold">Recomposição da Temporada {season.year}</h3>
            <p className="text-xs text-muted-foreground max-w-xl">
              Reconcilia o lineup congelado com os contratos ativos (SEASON-2027-REPAIR-01). Não
              reexecuta a transição anual: 2026 permanece imutável.
            </p>
          </div>
        </div>
        <Button onClick={openPreview} className="font-bold">
          <Wrench className="w-4 h-4 mr-2" /> Abrir Prévia do Repair
        </Button>
      </div>

      <Dialog open={open} onOpenChange={(o) => !applying && setOpen(o)}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Recomposição da Temporada {preview?.year ?? season.year}</DialogTitle>
            <DialogDescription>
              Compare a grade {preview ? preview.year - 1 : season.year - 1} com a grade{' '}
              {preview?.year ?? season.year} proposta e decida o destino da última equipe
              classificada antes de aplicar.
            </DialogDescription>
          </DialogHeader>

          {loadingPreview || !preview ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              Gerando prévia da recomposição...
            </div>
          ) : (
            <div className="space-y-4">
              {preview.officialResultBlock && (
                <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 flex items-start gap-2 text-xs text-red-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{preview.officialResultBlock}</span>
                </div>
              )}

              {/* Comparação equipe por equipe */}
              <div className="rounded-xl border border-border/40 overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-black/40 text-muted-foreground font-mono uppercase">
                    <tr>
                      <th className="text-left p-2">Equipe</th>
                      <th className="text-left p-2">Dupla {preview.year - 1}</th>
                      <th className="text-left p-2">Dupla {preview.year}</th>
                      <th className="text-left p-2">Motivo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.plan.comparisons.map((c) => (
                      <tr key={c.teamId} className="border-t border-border/20 align-top">
                        <td className="p-2 font-bold">
                          {c.teamName}
                          {c.teamId === career.managed_team_id && (
                            <Badge className="ml-2 bg-primary text-primary-foreground text-[9px]">
                              SUA EQUIPE
                            </Badge>
                          )}
                        </td>
                        <td className="p-2 font-mono">
                          {c.before[0]}
                          <br />
                          {c.before[1]}
                        </td>
                        <td className={`p-2 font-mono ${c.changed ? 'text-amber-300' : ''}`}>
                          {c.after[0]}
                          <br />
                          {c.after[1]}
                        </td>
                        <td className="p-2 text-muted-foreground">{c.motivo}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Decisão sobre a última equipe de 2026 */}
              {preview.plan.lastTeam2026 && (
                <div className="rounded-xl border border-border/40 p-3 space-y-3">
                  <div className="text-sm font-bold">
                    Última colocada de {preview.year - 1}:{' '}
                    <span className="text-amber-300">{preview.plan.lastTeam2026.teamName}</span>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap">
                    <label className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="radio"
                        checked={mode === 'KEEP'}
                        onChange={() => setMode('KEEP')}
                      />
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      Manter equipe na grade {preview.year}
                    </label>
                    <label className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="radio"
                        checked={mode === 'REPLACE'}
                        onChange={() => setMode('REPLACE')}
                      />
                      <ArrowRight className="w-4 h-4 text-red-400" />
                      Substituir equipe
                    </label>
                  </div>
                  {mode === 'REPLACE' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                      {candidates.map((c) => (
                        <button
                          key={c.teamId}
                          onClick={() => setReplacementTeamId(c.teamId)}
                          className={`text-left p-2 rounded-lg border text-xs transition-all ${
                            replacementTeamId === c.teamId
                              ? 'border-primary bg-primary/20'
                              : 'border-border/30 hover:border-border/60'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className="w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: c.corPrimaria }}
                            />
                            <span className="font-bold">{c.nome}</span>
                            <Badge variant="outline" className="text-[9px] px-1">
                              {c.tier}
                            </Badge>
                          </div>
                          <div className="text-muted-foreground mt-1 font-mono">
                            {c.pais} · Orçamento base {formatUsd(c.budgetEstimateUsd)}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                  {mode === 'KEEP' && (
                    <p className="text-[11px] text-muted-foreground">
                      A equipe mantém identidade e estrutura; o mercado IA pode alterar seus
                      pilotos.
                    </p>
                  )}
                  {mode === 'REPLACE' && (
                    <p className="text-[11px] text-muted-foreground">
                      O histórico da equipe substituída até {preview.year - 1} é preservado. Seus
                      pilotos retornam ao mercado como agentes livres.
                    </p>
                  )}
                </div>
              )}

              {/* Avisos */}
              {preview.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-[11px] text-amber-300 space-y-1">
                  {preview.warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Resultado após aplicar */}
              {applied && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-300 space-y-1">
                  <div className="flex items-center gap-2 font-bold">
                    <CheckCircle2 className="w-4 h-4" />
                    {applied.alreadyApplied
                      ? 'Repair idempotente: já aplicado anteriormente.'
                      : `Repair aplicado — ${applied.moves} movimentação(ões) auditadas.`}
                  </div>
                  {applied.receiptId && (
                    <div className="font-mono text-[10px]">Recibo: {applied.receiptId}</div>
                  )}
                  {applied.warnings.map((w, i) => (
                    <div key={i} className="text-[11px]">
                      • {w}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" disabled={applying} onClick={() => setOpen(false)}>
              Fechar
            </Button>
            <Button
              onClick={handleApply}
              disabled={
                applying ||
                loadingPreview ||
                !preview ||
                Boolean(preview?.officialResultBlock) ||
                Boolean(applied)
              }
              className="font-bold"
            >
              {applying ? 'Aplicando...' : applied ? 'Aplicado' : 'Aplicar Recomposição'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default Season2027RepairPanel
