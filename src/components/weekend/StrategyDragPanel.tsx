/**
 * APEX GP Manager 2.0 — STRAT-DRAG-01 (27/12/2026)
 *
 * ESTE PAINEL SUBSTITUI o `StrategyEditorPanel` na tela de Engenharia de Pneus.
 *
 * Por que um wrapper em vez de reescrever o `StrategyEditorPanel` inteiro:
 * o painel antigo carregava junto o CRUD e a persistência (que estão certos e
 * testados, no `useStrategyEditor`). O que o dono reprovou foi a FORMA DE EDITAR
 * — cards e `<input type="number">`. Então o hook continua sendo o motor; o que
 * muda é a superfície (`StrategyDragEditor`: arrasto, imagem do pneu, parecer).
 *
 * O que este wrapper garante:
 *  - edita a estratégia SELECIONADA pelo mesmo caminho de gravação do painel
 *    antigo (`reflowCustomStrategy`): biblioteca no evento + aplicação no draft;
 *  - QUALQUER estratégia é editável, inclusive as automáticas A/B/C. Ao editar
 *    uma automática, ele CRIA uma personalizada a partir dela e passa a editar a
 *    cópia — é o que "construir a estratégia que eu quiser" exige: o jogador
 *    parte da base que o engenheiro sugeriu e ajusta, sem começar do zero, e a
 *    automática fica intacta para comparar.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { StrategyDragEditor } from './StrategyDragEditor'
import { useStrategyEditor } from './useStrategyEditor'
import { createCustomStrategy, type StrategyEntry } from '@/services/strategyEditorService'
import type { TyreCompoundExtended } from '@/services/raceInteractiveModel'
import type { DriverStrategyPreview, RaceStrategyPreview } from '@/services/raceStrategyService'
import type { SeasonEventRecord } from '@/services/teamManagement'

export interface StrategyDragPanelProps {
  preview: RaceStrategyPreview
  event: SeasonEventRecord
  isSprint?: boolean
  draft: DriverStrategyPreview[]
  onApply?: (
    updatedPreview: DriverStrategyPreview[],
    meta: { carIndex: 1 | 2; blocked: boolean },
  ) => void
  onBlockedChange?: (blocked: boolean) => void
}

export function StrategyDragPanel({
  preview,
  event,
  isSprint = false,
  draft,
  onApply,
}: StrategyDragPanelProps) {
  const drv1 = draft.find((d) => d.carIndex === 1)
  const drv2 = draft.find((d) => d.carIndex === 2)
  const [carro, setCarro] = useState<1 | 2>(1)

  const {
    rainLikely,
    totalLaps,
    editorState,
    strategiesByCar,
    addCustomStrategy,
    reflowCustomStrategy,
    selectStrategy,
  } = useStrategyEditor({ preview, draft, isSprint, event, onDraftChanged: onApply })

  const drv = carro === 1 ? drv1 : drv2
  const chave = `car${carro}` as 'car1' | 'car2'
  const estrategias = strategiesByCar[chave]
  const selecionadaId = editorState.selection[chave]

  // Sem seleção: usa a primeira, para o jogador ver o plano e poder arrastar.
  useEffect(() => {
    if (!selecionadaId && estrategias.length > 0) {
      selectStrategy(carro, estrategias[0].id)
    }
  }, [selecionadaId, estrategias, carro, selectStrategy])

  // Compostos que o carro REALMENTE tem no estoque.
  const compostosDisponiveis = useMemo<TyreCompoundExtended[]>(() => {
    if (!drv) return []
    const set = new Set<TyreCompoundExtended>()
    for (const s of drv.inventory) {
      if (s.isAvailable !== false && (s.lifePct ?? 100) > 0) set.add(s.compound)
    }
    return Array.from(set)
  }, [drv])

  /**
   * Edita os stints da estratégia selecionada.
   *
   * Se a selecionada é AUTOMÁTICA (A/B/C), cria uma personalizada a partir dela,
   * aplica a edição na cópia e passa a selecionar a cópia — a automática fica
   * intacta como referência.
   */
  const aoMudarStints = useCallback(
    async (stints: StrategyEntry['stints']) => {
      const atual = estrategias.find((e) => e.id === selecionadaId) || estrategias[0]
      if (!atual) return

      if (atual.kind === 'AUTO') {
        // Clona a automática numa personalizada e edita a cópia.
        const usadas = new Set((estrategias.map((s) => s.letter).filter(Boolean) as string[]) || [])
        let letra = 'D'
        for (const ch of 'DEFGHIJKLMNOPQRSTUVWXYZ') {
          if (!usadas.has(ch)) {
            letra = ch
            break
          }
        }
        const copia: StrategyEntry = {
          ...createCustomStrategy(undefined, totalLaps, Array.from(usadas)),
          letter: letra,
          name: `${atual.name} (editada)`,
          stints,
          plannedStops: stints.length - 1,
        }
        const criada = await addCustomStrategy(carro)
        const alvoId = criada?.id || copia.id
        await reflowCustomStrategy(carro, alvoId, { ...copia, id: alvoId })
        return
      }

      const atualizada: StrategyEntry = {
        ...atual,
        stints,
        plannedStops: stints.length - 1,
      }
      await reflowCustomStrategy(carro, atual.id, atualizada)
    },
    [estrategias, selecionadaId, carro, totalLaps, addCustomStrategy, reflowCustomStrategy],
  )

  if (!drv) {
    return (
      <div className="rounded-xl border border-border/50 bg-card/40 p-4 text-xs text-muted-foreground">
        Carro {carro}: sem piloto no rascunho de estratégia.
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/* Alternância Carro 1 / Carro 2 — alvo grande, funciona no dedo */}
      <div className="flex gap-1.5">
        {([1, 2] as const).map((c) => {
          const d = c === 1 ? drv1 : drv2
          const ativo = carro === c
          return (
            <button
              key={c}
              type="button"
              onClick={() => setCarro(c)}
              className={`min-h-[42px] flex-1 rounded-lg border px-3 py-1.5 text-left transition-colors ${
                ativo
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border/50 bg-card/40 text-muted-foreground'
              }`}
            >
              <span className="block text-[10px] font-black uppercase tracking-wider">
                Carro {c}
              </span>
              <span className="block truncate text-[11px] font-semibold">
                {d?.driverName || 'sem piloto'}
              </span>
            </button>
          )
        })}
      </div>

      <StrategyDragEditor
        estrategias={estrategias}
        selecionadaId={selecionadaId}
        totalLaps={totalLaps}
        chuvaProvavel={rainLikely}
        compostosDisponiveis={compostosDisponiveis}
        piloto={drv.driverName}
        aoMudarStints={(stints) => void aoMudarStints(stints)}
        aoCriar={() => void addCustomStrategy(carro)}
        aoSelecionar={(id) => void selectStrategy(carro, id)}
      />
    </div>
  )
}

export default StrategyDragPanel
