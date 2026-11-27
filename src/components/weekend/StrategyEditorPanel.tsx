/**
 * APEX GP Manager 2.0 — STRATEGY-EDITOR-01 — Painel do editor de estratégia.
 *
 * UI do editor pré-largada (item 1 da ETAPA 2): cards das estratégias
 * automáticas A/B/C + lista de personalizadas com CRUD completo (criar,
 * duplicar, renomear, editar volta/composto, excluir), timeline visual por
 * carro reutilizando o StrategyTimeline já homologado do RaceStrategyConfigurator,
 * seleção independente por carro (applyEntryToPreview no strategyDraft do
 * RaceLivePage), bloqueio de composto/jogo indisponível no estoque físico e
 * alerta regulamentar visível (PLANNED_WARNING ≠ infração consumada).
 * Responsivo: mobile ~390px usa alternância Carro 1 / Carro 2 (nada sobreposto,
 * nada cortado, sem rolagem horizontal exceto a própria timeline por volta).
 */

import React, { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { AlertTriangle, Ban, Copy, Plus, Trash2, Pencil } from 'lucide-react'
import {
  COMPOUND_BAR_COLOR,
  COMPOUND_SHORT,
  estimateStrategyTime,
  formatEstimatedTime,
  type StrategyEntry,
} from '@/services/strategyEditorService'
import { StrategyTimeline } from '@/components/RaceStrategyConfigurator'
import type { DriverStrategyPreview, RaceStrategyPreview } from '@/services/raceStrategyService'
import { useStrategyEditor } from './useStrategyEditor'
import type { SeasonEventRecord } from '@/services/teamManagement'

interface StrategyEditorPanelProps {
  preview: RaceStrategyPreview
  event: SeasonEventRecord
  isSprint?: boolean
  /** Draft de 2 pilotos (carIndex 1 e 2) mantido pelo RaceLivePage. */
  draft: DriverStrategyPreview[]
  /** Notifica a página que o draft mudou (aplicação da seleção por carro). */
  onApply?: (
    updatedPreview: DriverStrategyPreview[],
    meta: { carIndex: 1 | 2; blocked: boolean },
  ) => void
  /** Notifica bloqueio de estoque físico (indisponível ⇒ confirmar desabilitado). */
  onBlockedChange?: (blocked: boolean) => void
}

export const StrategyEditorPanel: React.FC<StrategyEditorPanelProps> = ({
  preview,
  event,
  isSprint = false,
  draft,
  onApply,
  onBlockedChange,
}) => {
  const drv1 = draft.find((d) => d.carIndex === 1)
  const drv2 = draft.find((d) => d.carIndex === 2)

  const {
    rainLikely,
    totalLaps,
    editorState,
    strategiesByCar,
    validationByCar,
    persisting,
    addCustomStrategy,
    duplicateCustomStrategy,
    renameCustomStrategy,
    reflowCustomStrategy,
    deleteCustomStrategy,
    selectStrategy,
  } = useStrategyEditor({ preview, draft, isSprint, event, onDraftChanged: onApply })

  // Mobile: alterna entre Carro 1 e Carro 2 (um por vez em ~390px)
  const [mobileCar, setMobileCar] = useState<1 | 2>(1)
  const [renaming, setRenaming] = useState<{ car: 1 | 2; id: string; value: string } | null>(null)

  // Bloqueio de confirmação: seleção ativa com problema operacional de estoque.
  const blocked = useMemo(() => {
    const hasIssue = (carIdx: 1 | 2) => {
      const sel = editorState.selection[`car${carIdx}` as 'car1' | 'car2']
      if (!sel) return false
      const entry = strategiesByCar[`car${carIdx}` as 'car1' | 'car2']?.find((s) => s.id === sel)
      return !!entry && entry.operationalIssues.length > 0
    }
    return (drv1 ? hasIssue(1) : false) || (drv2 ? hasIssue(2) : false)
  }, [editorState.selection, strategiesByCar, drv1, drv2])

  useEffect(() => {
    onBlockedChange?.(blocked)
  }, [blocked, onBlockedChange])

  // Desktop: mostra os dois carros lado a lado.
  const cars: Array<1 | 2> = [1, 2]

  return (
    <div className="space-y-4 min-w-0">
      {/* Aviso regulamentar global (contexto do GP) */}
      {rainLikely && (
        <div className="rounded-xl border border-blue-500/40 bg-blue-500/10 p-3 text-xs text-blue-200">
          Chuva prevista no GP: a regra dos 2 compostos secos <strong>não se aplica</strong> quando
          o plano usa intermediários ou pneus de chuva.
        </div>
      )}

      {/* ===== Mobile: alternância Carro 1 / Carro 2 ===== */}
      <div className="flex gap-1.5 md:hidden">
        {cars.map((carIdx) => (
          <button
            key={carIdx}
            type="button"
            onClick={() => setMobileCar(carIdx)}
            className={`flex-1 rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${
              mobileCar === carIdx
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border/50 bg-card/40 text-muted-foreground'
            }`}
          >
            Carro {carIdx}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
        {cars.map((carIdx) => {
          const hiddenOnMobile = carIdx !== mobileCar
          return (
            <div key={carIdx} className={`min-w-0 ${hiddenOnMobile ? 'hidden md:block' : 'block'}`}>
              <CarStrategyColumn
                carIndex={carIdx}
                drv={carIdx === 1 ? drv1 : drv2}
                preview={preview}
                strategies={strategiesByCar[`car${carIdx}` as 'car1' | 'car2'] || []}
                selectedId={editorState.selection[`car${carIdx}` as 'car1' | 'car2']}
                selectedEntry={validationByCar[`car${carIdx}` as 'car1' | 'car2']}
                rainLikely={rainLikely}
                totalLaps={totalLaps}
                persisting={persisting}
                renaming={renaming}
                onSetRenaming={setRenaming}
                onSelect={(id) => {
                  const res = selectStrategy(carIdx, id)
                  if (!res.ok) onBlockedChange?.(true)
                }}
                onAdd={() => void addCustomStrategy(carIdx)}
                onDuplicate={(id) => void duplicateCustomStrategy(carIdx, id)}
                onRename={(id, name) => {
                  setRenaming(null)
                  void renameCustomStrategy(carIdx, id, name)
                }}
                onReflow={(entryId, updated) => void reflowCustomStrategy(carIdx, entryId, updated)}
                onDelete={(id) => void deleteCustomStrategy(carIdx, id)}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ===== Coluna de um carro (desktop lado a lado, mobile alternada) =====

interface CarStrategyColumnProps {
  carIndex: 1 | 2
  drv: DriverStrategyPreview | undefined
  preview: RaceStrategyPreview
  strategies: StrategyEntry[]
  selectedId: string | null
  selectedEntry: StrategyEntry | null
  rainLikely: boolean
  totalLaps: number
  persisting: boolean
  renaming: { car: 1 | 2; id: string; value: string } | null
  onSetRenaming: (v: { car: 1 | 2; id: string; value: string } | null) => void
  onSelect: (id: string | null) => void
  onAdd: () => void
  onDuplicate: (id: string) => void
  onRename: (id: string, name: string) => void
  onReflow: (entryId: string, updated: StrategyEntry) => void
  onDelete: (id: string) => void
}

const CarStrategyColumn: React.FC<CarStrategyColumnProps> = ({
  carIndex,
  drv,
  preview,
  strategies,
  selectedId,
  selectedEntry,
  rainLikely,
  totalLaps,
  persisting,
  renaming,
  onSetRenaming,
  onSelect,
  onAdd,
  onDuplicate,
  onRename,
  onReflow,
  onDelete,
}) => {
  // Limitação declarada: sem perda de pit/canal de tempos exposto, a estimativa
  // de tempo aparece como "—" (estimateStrategyTime exige pitLossS numérico).
  const lapSecondsByCompound = useMemo(
    () => (preview as { lapSecondsByCompound?: Record<string, number> }).lapSecondsByCompound,
    [preview],
  )
  const pitLossS = (preview as { pitLossS?: number }).pitLossS

  if (!drv) {
    return (
      <div className="rounded-2xl border border-border/50 bg-card/40 p-4 text-xs text-muted-foreground">
        Carro {carIndex}: sem piloto no draft.
      </div>
    )
  }

  const emptyInv = (comp: string) =>
    !drv.inventory.some(
      (s) => s.compound === comp && s.isAvailable !== false && (s.lifePct ?? 100) > 0,
    )

  return (
    <div className="rounded-2xl border border-border/50 bg-card/40 p-3 sm:p-4 space-y-3 shadow-md min-w-0">
      <div className="flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <h4 className="text-sm font-bold truncate">Carro {carIndex}</h4>
          <p className="text-[11px] text-muted-foreground truncate">
            {drv.driverName} · {drv.plannedStops} parada(s) planejada(s)
          </p>
        </div>
        <Button size="sm" variant="outline" className="gap-1 shrink-0" onClick={onAdd}>
          <Plus className="w-3.5 h-3.5" /> Nova
        </Button>
      </div>

      {/* Timeline visual (reuso do componente homologado) */}
      {selectedEntry && (
        <div className="overflow-x-auto pb-1">
          <StrategyTimeline
            stints={selectedEntry.stints.map((s) => ({
              stintIndex: s.stintIndex,
              plannedStartLap: s.plannedStartLap,
              endLap: s.endLap ?? totalLaps,
              compound: s.compound,
              tyreSetId: s.tyreSetId,
              tyreSetLabel: s.tyreSetLabel,
              lifePct: s.lifePct,
              condition: s.condition,
            }))}
            totalLaps={totalLaps}
          />
        </div>
      )}

      {/* ===== Cards de estratégia ===== */}
      <div className="space-y-2">
        {strategies.map((entry) => {
          const isSelected = selectedId === entry.id
          const hasBlockingStockIssue = entry.operationalIssues.length > 0
          const time = estimateStrategyTime(entry.stints, lapSecondsByCompound, pitLossS)
          return (
            <div
              key={entry.id}
              className={`rounded-xl border p-2.5 space-y-2 min-w-0 transition-colors ${
                isSelected
                  ? 'border-primary bg-primary/5'
                  : 'border-border/40 bg-black/20 hover:border-border/70'
              } ${hasBlockingStockIssue && !isSelected ? 'opacity-70' : ''}`}
            >
              {/* Cabeçalho do card */}
              <div className="flex items-center justify-between gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => onSelect(isSelected ? null : entry.id)}
                  className="flex items-center gap-2 min-w-0 flex-1 text-left"
                >
                  <span
                    className={`w-6 h-6 rounded-md shrink-0 flex items-center justify-center text-xs font-black ${
                      isSelected ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'
                    }`}
                  >
                    {entry.letter}
                  </span>
                  <span className="min-w-0 flex-1">
                    {renaming?.car === carIndex && renaming.id === entry.id ? (
                      <Input
                        autoFocus
                        value={renaming.value}
                        onChange={(e) => onSetRenaming({ ...renaming, value: e.target.value })}
                        onBlur={() => onRename(entry.id, renaming.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') onRename(entry.id, renaming.value)
                        }}
                        className="h-6 text-xs"
                      />
                    ) : (
                      <span className="text-xs font-bold truncate block">{entry.name}</span>
                    )}
                    <span className="text-[10px] text-muted-foreground block">
                      {entry.plannedStops} parada(s) · tempo {formatEstimatedTime(time)}
                    </span>
                  </span>
                </button>

                {/* CRUD apenas para personalizadas */}
                {entry.kind === 'CUSTOM' && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6"
                      title="Renomear"
                      onClick={() =>
                        onSetRenaming({ car: carIndex, id: entry.id, value: entry.name })
                      }
                    >
                      <Pencil className="w-3 h-3" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6"
                      title="Duplicar"
                      onClick={() => onDuplicate(entry.id)}
                    >
                      <Copy className="w-3 h-3" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-6 w-6 text-red-400"
                      title="Excluir"
                      onClick={() => onDelete(entry.id)}
                    >
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                )}
              </div>

              {/* Compostos por stint (barras coloridas) */}
              <div className="flex items-center gap-1 flex-wrap">
                {entry.stints.map((s) => (
                  <span
                    key={s.stintIndex}
                    title={`Stint ${s.stintIndex + 1} · volta ${s.plannedStartLap}${
                      s.tyreSetLabel ? ` · ${s.tyreSetLabel}` : ''
                    }`}
                    className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-bold text-white ${COMPOUND_BAR_COLOR[s.compound]} ${
                      hasBlockingStockIssue ? 'ring-1 ring-red-500/40' : ''
                    }`}
                  >
                    {COMPOUND_SHORT[s.compound]}
                    {s.stintIndex > 0 && <span className="opacity-80">·v{s.plannedStartLap}</span>}
                  </span>
                ))}
              </div>

              {/* Alerta regulamentar (PLANNED_WARNING ≠ infração consumada) */}
              {!entry.regulationOk && entry.regulationSeverity === 'PLANNED_WARNING' && (
                <div className="flex items-start gap-1.5 rounded-lg bg-amber-500/10 border border-amber-500/40 p-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-[10px] text-amber-200 min-w-0">
                    {entry.regulationIssues.map((i, k) => (
                      <p key={k}>{i}</p>
                    ))}
                    <p className="text-amber-300/70 mt-0.5">
                      Aviso planejado — ainda é possível salvar; infração só é consumada na
                      homologação.
                    </p>
                  </div>
                </div>
              )}

              {/* Problemas operacionais de estoque físico — BLOQUEIO real: a
                  seleção é recusada (sem criar pneus). */}
              {entry.operationalIssues.length > 0 && (
                <div className="flex items-start gap-1.5 rounded-lg bg-red-500/10 border border-red-500/40 p-1.5">
                  <Ban className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                  <div className="text-[10px] text-red-200 min-w-0">
                    {entry.operationalIssues.map((i, k) => (
                      <p key={k}>{i}</p>
                    ))}
                  </div>
                </div>
              )}

              {/* Edição de volta de parada por stint (somente personalizadas) */}
              {entry.kind === 'CUSTOM' && !hasBlockingStockIssue && (
                <div className="flex items-center gap-1 flex-wrap pt-0.5">
                  {entry.stints.map((s) =>
                    s.stintIndex > 0 ? (
                      <label
                        key={s.stintIndex}
                        className="flex items-center gap-0.5 text-[9px] font-mono text-muted-foreground"
                      >
                        v
                        <input
                          type="number"
                          min={2}
                          max={totalLaps}
                          value={s.plannedStartLap}
                          onChange={(e) => {
                            const v = Math.max(2, Math.min(totalLaps, Number(e.target.value) || 2))
                            const updatedStints = entry.stints.map((x) =>
                              x.stintIndex === s.stintIndex
                                ? { ...x, plannedStartLap: v }
                                : { ...x },
                            )
                            onReflow(entry.id, { ...entry, stints: updatedStints })
                          }}
                          className="w-11 h-5 text-center rounded bg-black/40 border border-border/40 text-[10px]"
                        />
                      </label>
                    ) : null,
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {strategies.length === 0 && (
        <p className="text-[11px] text-muted-foreground">
          Nenhuma estratégia gerada para este carro.
        </p>
      )}

      {/* Aviso de estoque zerado global do carro */}
      <div className="text-[9px] text-muted-foreground font-mono">
        Estoque:{' '}
        {['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET'].map((c) => (
          <span key={c} className={emptyInv(c) ? 'text-red-400' : ''}>
            {c[0]}
            {emptyInv(c) ? '✗' : '✓'}{' '}
          </span>
        ))}
        (S/M/H/I/W)
      </div>
      {persisting && (
        <p className="text-[9px] text-muted-foreground animate-pulse">Salvando biblioteca…</p>
      )}
      {rainLikely && (
        <Badge variant="outline" className="text-[9px] border-blue-500/40 text-blue-300">
          Exceção I/W ativa
        </Badge>
      )}
    </div>
  )
}
