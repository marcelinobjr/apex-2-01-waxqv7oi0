/**
 * APEX GP Manager 2.0 — STRATEGY-EDITOR-01 — Hook do editor de estratégia.
 *
 * Separa o cálculo do modelo (biblioteca A/B/C + personalizadas, seleção por
 * carro, validação e persistência) do JSX do StrategyEditorPanel. Toda a
 * persistência delega ao strategyEditorService (fonte de verdade: season_event
 * em results.strategyEditorLibrary / results.strategyEditorSelection — a mesma
 * do results.strategyPlan; localStorage apenas fallback secundário marcado).
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  generateAutoStrategies,
  createCustomStrategy,
  duplicateStrategy,
  reflowStintLaps,
  refreshEntryValidation,
  loadStrategyLibrary,
  persistStrategyLibrary,
  type StrategyEntry,
  type StrategyLibrary,
  type StrategySelection,
} from '@/services/strategyEditorService'
import type { DriverStrategyPreview, RaceStrategyPreview } from '@/services/raceStrategyService'
import { applyEntryToPreview } from '@/services/strategyEditorService'
import type { SeasonEventRecord } from '@/services/teamManagement'

// Estado interno: bibliotecas e seleções independentes POR CARRO.
export interface StrategyEditorState {
  library: StrategyLibrary
  selection: StrategySelection
}

interface UseStrategyEditorOptions {
  preview: RaceStrategyPreview
  draft: DriverStrategyPreview[]
  isSprint: boolean
  /** Registro canônico do season_event (fonte de verdade da persistência). */
  event: { id: string; results?: unknown }
  onDraftChanged?: (
    nextDraft: DriverStrategyPreview[],
    meta: { carIndex: 1 | 2; blocked: boolean },
  ) => void
}

export function useStrategyEditor(options: UseStrategyEditorOptions) {
  const { preview, draft, isSprint, event, onDraftChanged } = options

  const eventId = event.id
  const rainLikely = (preview.weather?.expectedRainLaps || 0) > 0
  const totalLaps = preview.totalLaps
  const [editorState, setEditorState] = useState<StrategyEditorState>(() => ({
    library: { car1: [], car2: [] },
    selection: { car1: null, car2: null },
  }))
  const [persisting, setPersisting] = useState(false)

  // ===== Persistência (sempre grava o par biblioteca+seleção no evento) =====

  const persistNow = useCallback(
    async (next: StrategyEditorState) => {
      setPersisting(true)
      try {
        await persistStrategyLibrary(event, {
          library: next.library,
          selection: next.selection,
        })
      } finally {
        setPersisting(false)
      }
    },
    [event],
  )

  // ===== Bootstrap: carrega biblioteca/seleção persistidas do evento =====

  useEffect(() => {
    let cancelled = false
    try {
      const payload = loadStrategyLibrary(event)
      if (!cancelled && payload) {
        setEditorState({ library: payload.library, selection: payload.selection })
      }
    } catch {
      /* sem biblioteca persistida: começa vazia */
    }
    return () => {
      cancelled = true
    }
    // Recarrega só quando o evento muda (a biblioteca é por evento, não por prévia)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event.id])

  // ===== Estratégias automáticas A/B/C (derivadas da prévia do motor) =====

  const autoByCar = useMemo(() => {
    const build = (carIndex: 1 | 2): StrategyEntry[] => {
      const drv = draft.find((d) => d.carIndex === carIndex)
      if (!drv) return []
      return generateAutoStrategies(drv, totalLaps, { isSprint, rainLikely })
    }
    return { car1: build(1), car2: build(2) }
  }, [draft, totalLaps, isSprint, rainLikely])

  // ===== Biblioteca combinada = automáticas + personalizadas =====

  const strategiesByCar = useMemo(
    () => ({
      car1: [...autoByCar.car1, ...editorState.library.car1],
      car2: [...autoByCar.car2, ...editorState.library.car2],
    }),
    [autoByCar, editorState.library],
  )

  // ===== Validação da seleção de cada carro (regulamentar + operacional) =====

  const validationByCar = useMemo(() => {
    const evaluate = (carIndex: 1 | 2): StrategyEntry | null => {
      const selId = editorState.selection[`car${carIndex}`]
      const drv = draft.find((d) => d.carIndex === carIndex)
      if (!selId || !drv) return null
      const entry = strategiesByCar[`car${carIndex}`].find((s) => s.id === selId)
      if (!entry) return null
      return refreshEntryValidation(entry, drv, rainLikely)
    }
    return { car1: evaluate(1), car2: evaluate(2) }
  }, [editorState.selection, draft, strategiesByCar, rainLikely])

  // ===== CRUD de estratégias personalizadas =====

  /**
   * Cria uma personalizada e DEVOLVE a criada.
   *
   * STRAT-DRAG-01 (27/12/2026): o editor por arrasto precisa do id da estratégia
   * recém-criada para aplicar nela os stints que o jogador montou na tela. Antes
   * a função não devolvia nada e quem a chamava tinha de "adivinhar" a nova
   * entrada pela letra — frágil e errado quando duas criações aconteciam juntas.
   */
  const addCustomStrategy = useCallback(
    async (carIndex: 1 | 2): Promise<StrategyEntry | null> => {
      const key = `car${carIndex}` as 'car1' | 'car2'
      const existing = editorState.library[key]
      const usedLetters = [...autoByCar[key].map((s) => s.letter), ...existing.map((s) => s.letter)]
      const fresh = createCustomStrategy(undefined, totalLaps, usedLetters)
      const next: StrategyEditorState = {
        library: { ...editorState.library, [key]: [...existing, fresh] },
        selection: editorState.selection,
      }
      setEditorState(next)
      await persistNow(next)
      return fresh
    },
    [editorState, autoByCar, totalLaps, persistNow],
  )

  const duplicateCustomStrategy = useCallback(
    async (carIndex: 1 | 2, entryId: string) => {
      const key = `car${carIndex}` as 'car1' | 'car2'
      const existing = editorState.library[key]
      const source = existing.find((s) => s.id === entryId)
      if (!source) return
      const usedLetters = [...autoByCar[key].map((s) => s.letter), ...existing.map((s) => s.letter)]
      const copy = duplicateStrategy(source, totalLaps, usedLetters)
      const next: StrategyEditorState = {
        library: { ...editorState.library, [key]: [...existing, copy] },
        selection: editorState.selection,
      }
      setEditorState(next)
      await persistNow(next)
    },
    [editorState, autoByCar, totalLaps, persistNow],
  )

  const renameCustomStrategy = useCallback(
    async (carIndex: 1 | 2, entryId: string, name: string) => {
      const key = `car${carIndex}` as 'car1' | 'car2'
      const next: StrategyEditorState = {
        library: {
          ...editorState.library,
          [key]: editorState.library[key].map((s) =>
            s.id === entryId ? { ...s, name: name.slice(0, 32) } : s,
          ),
        },
        selection: editorState.selection,
      }
      setEditorState(next)
      await persistNow(next)
    },
    [editorState, persistNow],
  )

  const reflowCustomStrategy = useCallback(
    async (carIndex: 1 | 2, entryId: string, updated: StrategyEntry) => {
      const key = `car${carIndex}` as 'car1' | 'car2'
      // Reflow ordena endLap/laps; a volta alterada é a do stint com maior
      // diferença — aqui o painel sempre envia a entry já com a volta nova.
      const changed = updated.stints.reduce((acc, s, i) => {
        const before = editorState.library[key].find((x) => x.id === entryId)?.stints[i]
        return before && before.plannedStartLap !== s.plannedStartLap ? s.stintIndex : acc
      }, -1)
      const reflowed: StrategyEntry = {
        ...updated,
        stints:
          changed >= 0
            ? reflowStintLaps(
                updated.stints,
                changed,
                updated.stints[changed].plannedStartLap,
                totalLaps,
              )
            : updated.stints.map((s) => ({ ...s })),
        plannedStops: updated.stints.length - 1,
      }
      const next: StrategyEditorState = {
        library: {
          ...editorState.library,
          [key]: editorState.library[key].map((s) => (s.id === entryId ? reflowed : s)),
        },
        selection: editorState.selection,
      }
      setEditorState(next)
      await persistNow(next)
    },
    [editorState, totalLaps, persistNow],
  )

  const deleteCustomStrategy = useCallback(
    async (carIndex: 1 | 2, entryId: string) => {
      const key = `car${carIndex}` as 'car1' | 'car2'
      const next: StrategyEditorState = {
        library: {
          ...editorState.library,
          [key]: editorState.library[key].filter((s) => s.id !== entryId),
        },
        selection: {
          ...editorState.selection,
          [`car${carIndex}`]:
            editorState.selection[`car${carIndex}`] === entryId
              ? null
              : editorState.selection[`car${carIndex}`],
        },
      }
      setEditorState(next)
      await persistNow(next)
    },
    [editorState, persistNow],
  )

  // ===== Aplicação da seleção ao draft (fonte única: strategyDraft do RaceLivePage) =====

  const selectStrategy = useCallback(
    (carIndex: 1 | 2, entryId: string | null) => {
      const key = `car${carIndex}` as 'car1' | 'car2'
      const entry = entryId ? strategiesByCar[key].find((s) => s.id === entryId) || null : null
      const drv = draft.find((d) => d.carIndex === carIndex)

      // BLOQUEIO de estoque físico: sem conjunto disponível para o stint, a
      // seleção é recusada — pneus não são criados do nada.
      if (entry && drv) {
        const refreshed = refreshEntryValidation(entry, drv, rainLikely)
        if (refreshed.operationalIssues.length > 0) {
          return { ok: false, issues: refreshed.operationalIssues }
        }
      }

      const next: StrategyEditorState = {
        library: editorState.library,
        selection: { ...editorState.selection, [key]: entryId },
      }
      setEditorState(next)

      // Aplica ao draft APENAS deste carro (independência por carro)
      if (drv) {
        const nextDraft = draft.map((d) =>
          d.carIndex === carIndex && entry ? applyEntryToPreview(d, entry, totalLaps) : d,
        )
        onDraftChanged?.(nextDraft, { carIndex, blocked: false })
      } else {
        onDraftChanged?.(draft, { carIndex, blocked: false })
      }

      void persistNow(next)
      return { ok: true, issues: [] }
    },
    [editorState, draft, strategiesByCar, rainLikely, totalLaps, onDraftChanged, persistNow],
  )

  return {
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
    persistNow,
  }
}
