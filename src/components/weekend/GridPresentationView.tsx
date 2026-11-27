import React, { useState, useMemo } from 'react'
import { SeasonEventRecord } from '@/services/teamManagement'
import { CareerRecord } from '@/services/career'
import { WeekendProgressState, OfficialGridEntry } from '@/services/weekendModel'
import { findCanonicalDriver } from '@/data/game'
import { DriverTechnicalCard } from '@/components/career/DriverTechnicalCard'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { RaceGridView } from '@/components/weekend/RaceGridView'

export interface GridPresentationViewProps {
  event: SeasonEventRecord
  career: CareerRecord
  weekendState: WeekendProgressState
  isSprintGrid?: boolean
  onProceedToStart: () => void
  onSkipPresentation: () => void
  onBackToTable?: () => void
}

export const GridPresentationView: React.FC<GridPresentationViewProps> = ({
  event,
  career,
  weekendState,
  isSprintGrid = false,
  onProceedToStart,
  onSkipPresentation,
  onBackToTable,
}) => {
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null)
  const [isNavigating, setIsNavigating] = useState(false)

  // Consome EXATAMENTE o grid canônico existente sem reordenar tempos nem inventar ordem
  const rawEntries: OfficialGridEntry[] = useMemo(() => {
    return isSprintGrid ? weekendState.sprintGrid || [] : weekendState.officialGrid || []
  }, [isSprintGrid, weekendState.sprintGrid, weekendState.officialGrid])

  // Ação com proteção contra duplo acionamento.
  //
  // GRID-NAV-UNLOCK-01 (22/11/2026) — BOTÃO QUE MORRIA PARA SEMPRE.
  //
  // DEFEITO: `setIsNavigating(true)` era ligado e NUNCA desligado. Se
  // `onProceedToStart()` falhasse (rede, 429, erro de gravação do estado do fim de
  // semana) ou simplesmente não navegasse, o botão "INICIAR CORRIDA" ficava
  // `disabled` permanentemente — e a tela parecia travada/preta até recarregar.
  //
  // CORREÇÃO: se a navegação não acontecer, o botão volta a ficar disponível. O
  // `setTimeout` de 4s é rede de segurança: o caminho felizmente desmonta a tela
  // antes disso, e o usuário nunca vê o efeito.
  const handleProceed = () => {
    if (isNavigating) return
    setIsNavigating(true)
    try {
      onProceedToStart()
    } catch {
      setIsNavigating(false)
      return
    }
    // Se a tela não navegou (erro silencioso a montante), destrava o botão.
    setTimeout(() => setIsNavigating(false), 4000)
  }

  const selectedDriverObject = useMemo(() => {
    if (!selectedDriverId) return null
    return findCanonicalDriver(selectedDriverId)
  }, [selectedDriverId])

  // Converte a lista oficial do fim de semana para o formato canônico do RaceGridView
  const gridSlots = useMemo(() => {
    return rawEntries.map((entry) => {
      const pos = entry.finalPosition || entry.gridPosition
      const isPitLane =
        entry.status === 'DESCLASSIFICADO' ||
        (entry.penaltyReason && entry.penaltyReason.toLowerCase().includes('box')) ||
        (entry.penaltyReason && entry.penaltyReason.toLowerCase().includes('pit'))
      const timeS = entry.bestTimeS || entry.q3TimeS || entry.q2TimeS || entry.q1TimeS

      return {
        position: pos,
        driverId: entry.driverId,
        driverShort: entry.driverShort,
        driverName: entry.driverName,
        teamId: entry.teamId,
        teamName: entry.teamName,
        teamColor: entry.teamColor,
        isPlayerTeam: entry.isPlayerTeam,
        status: entry.status,
        penaltyPositions: entry.penaltyPositions,
        penaltyReason: entry.penaltyReason,
        qualifyingTimeS: timeS,
        startsFromPitLane: Boolean(isPitLane),
      }
    })
  }, [rawEntries])

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16 animate-in fade-in duration-300">
      <RaceGridView
        mode="START_GRID"
        slots={gridSlots}
        title={isSprintGrid ? 'Grid da Sprint' : 'Grid Oficial de Largada'}
        subtitle={
          isSprintGrid
            ? 'Posições oficiais apuradas na Qualificação Sprint (SQ1/SQ2/SQ3).'
            : 'Posições consolidadas de largada após homologação e penalidades.'
        }
        actionLabel="INICIAR CORRIDA"
        onAction={handleProceed}
        actionDisabled={isNavigating || gridSlots.length === 0}
        actionLoading={isNavigating}
        onSelectDriver={(id) => setSelectedDriverId(id)}
        onSecondaryAction={onBackToTable}
        secondaryActionLabel="Tabela Oficial"
      />

      {/* Modal / Dialog da Ficha Técnica Canônica do Piloto */}
      <Dialog
        open={Boolean(selectedDriverId && selectedDriverObject)}
        onOpenChange={(open) => {
          if (!open) setSelectedDriverId(null)
        }}
      >
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto bg-neutral-950 border-neutral-800 text-white p-6">
          <DialogHeader className="sr-only">
            <DialogTitle>Ficha Técnica do Piloto</DialogTitle>
            <DialogDescription>
              Consulta canônica aos atributos, histórico e contrato esportivo do piloto.
            </DialogDescription>
          </DialogHeader>
          {selectedDriverObject && (
            <DriverTechnicalCard
              driver={selectedDriverObject}
              career={career}
              onClose={() => setSelectedDriverId(null)}
              showComparison={true}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
