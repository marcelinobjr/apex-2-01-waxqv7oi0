import { useMemo, useState } from 'react'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { TeamTechnicalCard } from '@/components/career/TeamTechnicalCard'
import { DriverTechnicalCard } from '@/components/career/DriverTechnicalCard'
import { teams, type Driver } from '@/data/game'

interface TeamDialogByIdProps {
  teamId: string
  onClose: () => void
}

/**
 * Abre a ficha existente da equipe (TeamTechnicalCard dentro de Dialog, mesmo
 * padrão do CatalogPage) por id — nenhuma ficha nova é criada.
 */
export function TeamDialogById({ teamId, onClose }: TeamDialogByIdProps) {
  const team = useMemo(() => teams.find((t) => t.id === teamId) ?? null, [teamId])
  const [selectedDriver, setSelectedDriver] = useState<Driver | null>(null)

  if (!team) return null

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="max-w-4xl w-[95vw] sm:w-full bg-neutral-950 border border-neutral-800 p-4 sm:p-6 max-h-[92vh] overflow-y-auto shadow-2xl">
          <TeamTechnicalCard
            team={team}
            onClose={onClose}
            onSelectDriver={(d) => {
              onClose()
              setSelectedDriver(d)
            }}
          />
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!selectedDriver}
        onOpenChange={(open) => {
          if (!open) setSelectedDriver(null)
        }}
      >
        <DialogContent className="max-w-3xl w-[95vw] sm:w-full bg-neutral-950 border border-neutral-800 p-4 sm:p-6 max-h-[92vh] overflow-y-auto shadow-2xl">
          {selectedDriver && (
            <DriverTechnicalCard driver={selectedDriver} onClose={() => setSelectedDriver(null)} />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
