// src/components/season/Season2027PropagatePanel.tsx
// SEASON-2027-PROPAGATE-01 — Painel de propagação das estruturas derivadas de 2027
// para o estado pós-repair. Prévia primeiro; nada é alterado sem confirmação explícita.

import React, { useState } from 'react'
import { RefreshCw, CheckCircle2, AlertTriangle, ArrowRightLeft, Users } from 'lucide-react'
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
  buildSeason2027PropagationPreview,
  applySeason2027Propagation,
  invalidateCareerDataCaches,
  type PropagationPreview,
  type PropagationResult,
} from '@/services/season2027PropagateService'

interface Season2027PropagatePanelProps {
  career: CareerRecord
  season: SeasonRecord
  onApplied?: () => void | Promise<void>
}

export const Season2027PropagatePanel: React.FC<Season2027PropagatePanelProps> = ({
  career,
  season,
  onApplied,
}) => {
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<PropagationPreview | null>(null)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [applying, setApplying] = useState(false)
  const [applied, setApplied] = useState<PropagationResult | null>(null)

  const openPreview = async () => {
    setOpen(true)
    setLoadingPreview(true)
    try {
      const p = await buildSeason2027PropagationPreview(career)
      setPreview(p)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao gerar prévia da propagação')
      setOpen(false)
    } finally {
      setLoadingPreview(false)
    }
  }

  const handleApply = async () => {
    if (!preview) return
    setApplying(true)
    try {
      const res = await applySeason2027Propagation(career)
      setApplied(res)
      await invalidateCareerDataCaches()
      toast.success(
        res.alreadyApplied
          ? 'Propagação já havia sido aplicada — rerun idempotente.'
          : 'Propagação da temporada 2027 concluída! Recarregue para ver o estado atualizado.',
      )
      if (onApplied) await onApplied()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao aplicar a propagação')
    } finally {
      setApplying(false)
    }
  }

  return (
    <div className="rounded-2xl border border-border/50 bg-card/40 p-5 backdrop-blur space-y-3">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl bg-sky-500/15 border border-sky-500/30">
            <RefreshCw className="w-5 h-5 text-sky-400" />
          </div>
          <div>
            <h3 className="font-bold">Propagação do Roster {season.year}</h3>
            <p className="text-xs text-muted-foreground max-w-xl">
              Alinha classificações, eventos e dossiês aos contratos ativos e à teams_config_frozen
              reconciliada (SEASON-2027-PROPAGATE-01). Nunca toca em 2026 nem em resultados
              oficiais.
            </p>
          </div>
        </div>
        <Button onClick={openPreview} className="font-bold" variant="outline">
          <RefreshCw className="w-4 h-4 mr-2" /> Abrir Prévia da Propagação
        </Button>
      </div>

      <Dialog open={open} onOpenChange={(o) => !applying && setOpen(o)}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Propagação da Temporada {preview?.year ?? season.year}</DialogTitle>
            <DialogDescription>
              Reconstrói standings e eventos conforme o grid efetivo. Pontos legítimos são
              preservados pela identidade permanente.
            </DialogDescription>
          </DialogHeader>

          {loadingPreview || !preview ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              Gerando prévia da propagação...
            </div>
          ) : (
            <div className="space-y-4">
              {preview.officialResultBlock && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex items-start gap-2 text-xs text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Temporada em andamento: {preview.officialSessions.length} sessão(ões) já
                    oficializada(s). A reconciliação atualizará os mundiais de pilotos e
                    construtores preservando 100% dos resultados oficiais homologados.
                  </span>
                </div>
              )}

              {/* Grid efetivo por equipe */}
              <div className="rounded-xl border border-border/40 p-3 space-y-2">
                <div className="text-sm font-bold flex items-center gap-2">
                  <Users className="w-4 h-4 text-sky-400" /> Grid efetivo {preview.year}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {preview.roster
                    .filter((t) => t.inGrid)
                    .map((t) => (
                      <div
                        key={t.teamId}
                        className={`p-2 rounded-lg border text-xs font-mono ${
                          t.teamId === career.managed_team_id
                            ? 'border-primary bg-primary/20'
                            : 'border-border/30'
                        }`}
                      >
                        <div className="font-bold">{t.teamName}</div>
                        <div className="text-muted-foreground">
                          {t.drivers
                            .map((d) => `${d.role === 'CAR_1' ? 'C1' : 'C2'} ${d.driverName}`)
                            .join(' · ') || 'sem dupla ativa'}
                        </div>
                      </div>
                    ))}
                  {preview.roster
                    .filter((t) => !t.inGrid)
                    .map((t) => (
                      <div
                        key={t.teamId}
                        className="p-2 rounded-lg border border-border/20 text-xs font-mono opacity-60"
                      >
                        <div className="font-bold">{t.teamName}</div>
                        <div className="text-muted-foreground">Fora da grade atual</div>
                      </div>
                    ))}
                </div>
              </div>

              {/* Diff dos standings */}
              {(preview.standingsDiff.addedDrivers.length > 0 ||
                preview.standingsDiff.removedDrivers.length > 0 ||
                preview.standingsDiff.movedDrivers.length > 0 ||
                preview.standingsDiff.addedConstructors.length > 0 ||
                preview.standingsDiff.removedConstructors.length > 0) && (
                <div className="rounded-xl border border-border/40 p-3 space-y-1 text-xs font-mono">
                  <div className="text-sm font-bold font-sans mb-1">Mudanças nos standings</div>
                  {preview.standingsDiff.addedDrivers.map((d) => (
                    <div key={`a-${d.driverId}`} className="text-emerald-300">
                      + Piloto {d.driverName} ({d.teamId})
                    </div>
                  ))}
                  {preview.standingsDiff.removedDrivers.map((d) => (
                    <div key={`r-${d.driverId}`} className="text-red-300">
                      − Piloto {d.driverName} ({d.teamId})
                    </div>
                  ))}
                  {preview.standingsDiff.movedDrivers.map((d) => (
                    <div key={`m-${d.driverId}`} className="text-amber-300 flex items-center gap-1">
                      <ArrowRightLeft className="w-3 h-3" /> {d.driverId}: {d.fromTeamId} →{' '}
                      {d.toTeamId}
                    </div>
                  ))}
                  {preview.standingsDiff.addedConstructors.map((d) => (
                    <div key={`ca-${d.teamId}`} className="text-emerald-300">
                      + Construtor {d.teamName} ({d.teamId})
                    </div>
                  ))}
                  {preview.standingsDiff.removedConstructors.map((d) => (
                    <div key={`cr-${d.teamId}`} className="text-red-300">
                      − Construtor {d.teamName} ({d.teamId}) — histórico preservado
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="outline" className="font-mono">
                  {preview.eventsToReconcile} evento(s) a reconciliar
                </Badge>
                <Badge variant="outline" className="font-mono">
                  {preview.dossiersToUpdate.length} dossiê(s) a atualizar
                </Badge>
                <Badge
                  variant="outline"
                  className={`font-mono ${preview.technicalReadiness.ready ? 'text-emerald-300' : 'text-amber-300'}`}
                >
                  {preview.technicalReadiness.teamId || 'TECH'}:{' '}
                  {preview.technicalReadiness.ready
                    ? 'pronto'
                    : `faltando ${preview.technicalReadiness.missingByType.join(', ')}`}
                </Badge>
              </div>

              {preview.warnings
                .filter((w) => w !== preview.officialResultBlock)
                .map((w, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-[11px] text-amber-300 flex items-start gap-2"
                  >
                    <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}

              {applied && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-300 space-y-1">
                  <div className="flex items-center gap-2 font-bold">
                    <CheckCircle2 className="w-4 h-4" />
                    {applied.alreadyApplied
                      ? 'Propagação idempotente: já aplicada anteriormente.'
                      : 'Propagação aplicada.'}
                  </div>
                  <div className="font-mono text-[10px]">Recibo mestre: {applied.receiptId}</div>
                  <div className="font-mono text-[10px]">
                    Standings: {applied.standingsChanged} · Eventos: {applied.eventsReconciled} ·
                    Dossiês: {applied.dossiersUpdated} · Componentes: {applied.componentsCreated}
                  </div>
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
              disabled={applying || loadingPreview || !preview || Boolean(applied)}
              className="font-bold"
            >
              {applying ? 'Aplicando...' : applied ? 'Aplicado' : 'Aplicar Propagação'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default Season2027PropagatePanel
