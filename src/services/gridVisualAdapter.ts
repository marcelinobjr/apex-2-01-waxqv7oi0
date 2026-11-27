/**
 * src/services/gridVisualAdapter.ts
 * Adapter canônico para transformar o grid oficial de relargada (RedFlagGridSlot[])
 * no formato de slots consumido por RaceGridView (RaceGridSlot[]).
 *
 * Mapeamento 1:1, preservando estritamente ordem, pneus, penalidades,
 * status esportivo, déficit de voltas e largada dos boxes sem recalcular classificação.
 */

import { findCanonicalDriver } from '@/data/game'
import { resolveDriverTeamStatus } from '@/services/lineupResolver'
import type { CareerRecord } from '@/services/career'
import type { RedFlagGridSlot } from '@/services/raceIncidentModel'
import type { InteractiveDriverRuntimeState } from '@/services/raceInteractiveModel'
import type { RaceGridSlot } from '@/components/weekend/RaceGridView'

/**
 * Adapter mínimo para alimentar o RaceGridView com RedFlagGridSlot do canonicalRestartGrid
 * Mantém ordem e campos sem recalcular nem reordenar.
 */
export function mapRestartGridToRaceGridSlots(
  canonicalSlots: RedFlagGridSlot[],
  driversList: InteractiveDriverRuntimeState[],
  career?: CareerRecord | null,
): RaceGridSlot[] {
  return canonicalSlots.map((slot) => {
    const drvRuntime = driversList.find((d) => d.driverId === slot.driverId)
    const canonicalDrv = findCanonicalDriver(slot.driverId)
    const teamStatus = resolveDriverTeamStatus(slot.driverId, career)
    const teamId = drvRuntime?.teamId || teamStatus.currentTeamId || 'team_gen'
    const teamName = drvRuntime?.teamName || teamStatus.currentTeamName || slot.teamCode || 'Equipe'

    return {
      position: slot.position,
      driverId: slot.driverId,
      driverShort: slot.driverShort,
      driverName: slot.driverName,
      driverNumber: drvRuntime?.carIndex || canonicalDrv?.numeroPreferido || undefined,
      teamId,
      teamName,
      teamCode: slot.teamCode,
      teamColor: slot.teamColor,
      compound: slot.compound,
      tyreWearPct: slot.tyreWearPct,
      tyreSetId: slot.tyreSetId,
      startsFromPitLane: Boolean(slot.startsFromPitLane),
      lapDeficit: slot.lapDeficit,
      isPlayerTeam: slot.isPlayerTeam,
      status: slot.status,
    }
  })
}
