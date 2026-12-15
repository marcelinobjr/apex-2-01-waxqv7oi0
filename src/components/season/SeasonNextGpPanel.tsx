import type { Circuit } from '@/data/game'
import type { SeasonEventRecord } from '@/services/teamManagement'
import { CircuitDetailDialog } from './CircuitDetailDialog'
import { SeasonNextGpTechPanel } from './SeasonNextGpTechPanel'
import { SeasonCircuitHistoryPanel } from './SeasonCircuitHistoryPanel'
import { SeasonGpCareerHistoryTable } from './SeasonGpCareerHistoryTable'
import { WeekendStateRecoveryPanel } from './WeekendStateRecoveryPanel'

interface SeasonNextGpPanelProps {
  event: SeasonEventRecord
  circuit: Circuit | null
  onOpenCircuit?: (event: SeasonEventRecord) => void
  career: import('@/services/career').CareerRecord
  events: SeasonEventRecord[]
  onStateRepaired?: () => void | Promise<void>
}

/**
 * @deprecated UX-08 — painel antigo do próximo GP, NÃO renderizado na Visão
 * Geral (substituído pela composição SeasonCircuitHistoryPanel +
 * SeasonNextGpTechPanel + SeasonGpCareerHistoryTable em SeasonOverviewTab).
 * Mantido no projeto SEM nenhum mecanismo apagado, por decisão registrada.
 */
export function SeasonNextGpPanel({
  event,
  circuit,
  onOpenCircuit,
  career,
  events,
  onStateRepaired,
}: SeasonNextGpPanelProps) {
  return (
    <div className="stc-ov-grid">
      <SeasonCircuitHistoryPanel event={event} onOpenCircuit={onOpenCircuit} />
      <div className="stc-ov-col-right">
        <SeasonNextGpTechPanel
          event={event}
          circuit={circuit}
          onOpenCircuit={() => onOpenCircuit?.(event)}
        />
        <SeasonGpCareerHistoryTable rows={[]} />
      </div>
      <WeekendStateRecoveryPanel
        career={career}
        events={events}
        onStateRepaired={onStateRepaired ?? (() => {})}
        compact
        autoCheck
      />
      <CircuitDetailDialog circuit={circuit} event={event} open={false} onOpenChange={() => {}} />
    </div>
  )
}

export default SeasonNextGpPanel
