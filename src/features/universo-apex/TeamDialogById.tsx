import { useEffect, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { TeamTechnicalCard } from '@/components/career/TeamTechnicalCard'
import { DriverTechnicalCard } from '@/components/career/DriverTechnicalCard'
import type { DriverLineupStatus } from '@/services/lineupResolver'
import type { UniverseCareerData, UniverseTeamRow } from './useUniverseData'

interface TeamDialogByIdProps {
  row: UniverseTeamRow
  data: UniverseCareerData
  onClose: () => void
}

/**
 * Reutiliza as fichas com o mesmo contexto e a mesma projeção do Grid.
 * Trocar equipe por piloto não fecha o componente que mantém o diálogo.
 */
export function TeamDialogById({ row, data, onClose }: TeamDialogByIdProps) {
  if (!data.career) return null

  return (
    <TeamDialogSession
      key={`${data.career.id}:${data.career.current_year}:${row.id}`}
      row={row}
      data={data}
      career={data.career}
      onClose={onClose}
    />
  )
}

function TeamDialogSession({
  row,
  data,
  career,
  onClose,
}: TeamDialogByIdProps & { career: NonNullable<UniverseCareerData['career']> }) {
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null)
  const [returnTarget] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  )
  const driverTrigger = useRef<HTMLElement | null>(null)
  const backButton = useRef<HTMLButtonElement | null>(null)
  const selectedSeat = row.seats.find(
    (seat) => seat.status === 'confirmed' && seat.driver?.id === selectedDriverId,
  )
  const isReserve = row.lineupOverride.reserveDriver?.id === selectedDriverId
  const selectedDriver =
    selectedSeat?.driver ?? (isReserve ? row.lineupOverride.reserveDriver : null)
  const selectedDriverKey = selectedDriver?.id ?? null
  const selectedContract =
    selectedSeat?.contract ?? (isReserve ? row.lineupOverride.reserveDriverContract : undefined)

  useEffect(() => {
    if (selectedDriverId && !selectedDriver) setSelectedDriverId(null)
  }, [selectedDriverId, selectedDriver])

  useEffect(() => {
    if (selectedDriverKey) {
      backButton.current?.focus()
    } else if (driverTrigger.current?.isConnected) {
      driverTrigger.current.focus()
      driverTrigger.current = null
    }
  }, [selectedDriverKey])

  const driverLineup: DriverLineupStatus | undefined = selectedDriver
    ? {
        driverId: selectedDriver.id,
        currentTeamId: row.id,
        currentTeamName: row.nome,
        currentTeamCode: row.codigo,
        currentTeamColor: row.corPrimaria,
        role: isReserve ? 'RESERVE' : selectedSeat?.slot === 1 ? 'PRIMARY_1' : 'PRIMARY_2',
        statusLabel: 'Contratado',
        isContracted: true,
        contractSummary:
          selectedContract &&
          Number.isFinite(selectedContract.salary_annual) &&
          Number.isFinite(selectedContract.start_season) &&
          Number.isFinite(selectedContract.end_season)
            ? {
                salaryAnnual: selectedContract.salary_annual,
                durationYears: selectedContract.end_season - selectedContract.start_season + 1,
                endSeason: selectedContract.end_season,
                buyoutClause: Number.isFinite(selectedContract.buyout_clause)
                  ? selectedContract.buyout_clause
                  : undefined,
              }
            : undefined,
      }
    : undefined

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={`${selectedDriver ? 'max-w-3xl' : 'max-w-4xl'} w-[95vw] sm:w-full bg-neutral-950 border border-neutral-800 p-4 sm:p-6 max-h-[92vh] overflow-y-auto shadow-2xl`}
        onCloseAutoFocus={(event) => {
          if (returnTarget?.isConnected) {
            event.preventDefault()
            returnTarget.focus()
          }
        }}
      >
        <DialogTitle className="sr-only">
          {selectedDriver ? `Ficha de ${selectedDriver.nome}` : `Ficha de ${row.nome}`}
        </DialogTitle>
        <DialogDescription className="sr-only">
          Dados da carreira {career.name}, temporada {career.current_year}.
        </DialogDescription>
        {row.team ? (
          <div hidden={!!selectedDriver}>
            <TeamTechnicalCard
              team={row.team}
              career={career}
              contracts={data.contracts}
              careerState={data.state}
              engineLabel={row.engineSupplier || 'Motor não informado'}
              lineupOverride={row.lineupOverride}
              lineupStatusLabel={
                row.seats.some((seat) => seat.status !== 'confirmed' && seat.status !== 'vacant')
                  ? 'Escalação a confirmar'
                  : undefined
              }
              seatLabels={{
                driver1: row.seats.find((seat) => seat.slot === 1)?.label,
                driver2: row.seats.find((seat) => seat.slot === 2)?.label,
                reserve: row.reserveLabel,
              }}
              onClose={onClose}
              onSelectDriver={(driver) => {
                driverTrigger.current =
                  document.activeElement instanceof HTMLElement ? document.activeElement : null
                setSelectedDriverId(driver.id)
              }}
            />
          </div>
        ) : (
          <p className="text-sm text-neutral-300">Ficha da equipe indisponível.</p>
        )}
        {selectedDriver && (
          <div className="space-y-4">
            <Button
              ref={backButton}
              type="button"
              variant="outline"
              onClick={() => setSelectedDriverId(null)}
            >
              <ArrowLeft className="mr-2 h-4 w-4" /> Voltar à equipe
            </Button>
            <DriverTechnicalCard
              key={selectedDriver.id}
              driver={selectedDriver}
              career={career}
              contracts={data.contracts}
              careerState={data.state}
              lineupOverride={driverLineup}
              readOnly
              onClose={onClose}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
