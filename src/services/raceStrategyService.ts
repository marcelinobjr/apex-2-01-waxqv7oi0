/**
 * APEX GP Manager 2.0 — Serviço canônico de Estratégia Pré-Corrida (RACE-STRATEGY-01)
 *
 * Responsabilidades:
 * - Construir a tela de estratégia pré-corrida: pneus iniciais, conjuntos físicos disponíveis
 *   (com desgaste real do inventário canônico), número previsto de paradas, voltas planejadas,
 *   compostos por stint, postura de ritmo inicial e previsão climática.
 * - Persistir o plano confirmado (RaceStrategyPlan) no season_event (results.strategyPlan).
 * - Garantir que o Race Engine consuma EXATAMENTE os dados escolhidos pelo jogador.
 */

import pb from '@/lib/pocketbase/client'
import { circuits, drivers } from '@/data/game'
import { buildCompetitorsList, type CarSetupConfig } from '@/services/raceEngine'
import {
  generateInitialTyreInventory,
  adaptSimulationLapWeatherToTrackWeather,
} from '@/services/raceInteractiveEngine'
import { computeSessionWeatherSimulation } from '@/services/weatherTyreService'
import type {
  RaceStrategyPlan,
  StrategyStintPlan,
  PhysicalTyreSet,
  TyreCompoundExtended,
  PaceMode,
} from '@/services/raceInteractiveModel'
import { TYRE_COMPOUND_IMAGES } from '@/components/InteractivePitStopModal'
import type { CareerRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'

export interface StintPreviewEntry {
  stintIndex: number
  plannedStartLap: number
  endLap?: number // Volta final do stint (ex.: V18 em stint de 1..18 com parada ao fim da 18)
  compound: TyreCompoundExtended
  tyreSetId?: string
  tyreSetLabel?: string
  lifePct?: number
  condition?: PhysicalTyreSet['condition']
}

export interface DriverStrategyPreview {
  driverId: string
  driverName: string
  driverShort: string
  carIndex: 1 | 2
  gridPosition: number
  startingCompound: TyreCompoundExtended
  startingTyreSetId?: string
  startingTyreSetLifePct?: number
  plannedStops: number
  paceMode: PaceMode
  stints: StintPreviewEntry[]
  inventory: PhysicalTyreSet[]
}

export interface WeatherForecastSummary {
  baseCondition: 'SECO' | 'NUBLADO' | 'CHUVA_LEVE' | 'CHUVA_FORTE'
  conditionLabel: string
  rainIntensityPct: number
  airTempC: number
  trackTempC: number
  expectedRainLaps: number
  expectedRainTurnPoints: number[]
}

export interface RaceStrategyPreview {
  totalLaps: number
  circuitName: string
  drivers: DriverStrategyPreview[]
  weather: WeatherForecastSummary
}

const WEATHER_LABELS: Record<WeatherForecastSummary['baseCondition'], string> = {
  SECO: 'Seco',
  NUBLADO: 'Nublado (sem chuva prevista)',
  CHUVA_LEVE: 'Chuva leve',
  CHUVA_FORTE: 'Chuva forte',
}

export const STRATEGY_IMAGE_FOR = (compound: TyreCompoundExtended) => TYRE_COMPOUND_IMAGES[compound]

/** Determina a condição climática base do evento (event.weather ou SECO). */
function resolveBaseCondition(event: SeasonEventRecord): WeatherForecastSummary['baseCondition'] {
  const cond = (event.weather as { condition?: string } | undefined)?.condition
  if (cond === 'CHUVA_LEVE' || cond === 'CHUVA_FORTE' || cond === 'NUBLADO' || cond === 'SECO') {
    return cond
  }
  return 'SECO'
}

/**
 * Prévia canônica da estratégia: inventário real, previsão climática determinística
 * e plano de stints padrão (2 paradas quando o circuito é longo; 1 caso contrário).
 */
export function buildStrategyPreview(
  career: CareerRecord,
  event: SeasonEventRecord,
  setups: { car1: CarSetupConfig; car2: CarSetupConfig },
  isSprint?: boolean,
): RaceStrategyPreview {
  const circuit = circuits.find((c) => c.id === event.circuit_id) || circuits[0]
  const totalLaps = isSprint
    ? Math.max(10, Math.round((circuit.voltas || 50) * 0.3))
    : circuit.voltas || 50
  const competitors = buildCompetitorsList(career)
  const managedConfig = career.teams_config_frozen?.find(
    (tc) => tc.teamId === career.managed_team_id,
  )
  const playerDriverIds = [managedConfig?.driver1Id, managedConfig?.driver2Id].filter(
    (id): id is string => Boolean(id),
  )

  const playerCompetitors = competitors.filter((c) => c.isPlayerTeam)
  const seed = `${career.master_seed || 'APEX'}_Y${career.current_year || 2026}_R${event.round}`

  // Previsão climática determinística via simulação canônica (mesma curva consumida pelo Race Engine)
  const baseCondition = resolveBaseCondition(event)
  const simFn = computeSessionWeatherSimulation(
    circuit.id || circuit.nome,
    totalLaps,
    isSprint ? `SPRINT_${seed}` : `RACE_${seed}`,
    baseCondition,
  )
  const weatherFn = (lap: number) => adaptSimulationLapWeatherToTrackWeather(simFn(lap))
  const sampleLaps = [1, Math.floor(totalLaps * 0.33), Math.floor(totalLaps * 0.66), totalLaps]
  const samples = sampleLaps.map((l) => weatherFn(l))
  const expectedRainLaps = samples.filter((w) => w.condition !== 'SECO').length
  const expectedRainTurnPoints = samples
    .map((w, i) => (w.condition !== 'SECO' ? Math.ceil((sampleLaps[i] / totalLaps) * 3) : 0))
    .filter((v, i, arr) => v > 0 && arr.indexOf(v) === i)

  const weather: WeatherForecastSummary = {
    baseCondition,
    conditionLabel: WEATHER_LABELS[baseCondition],
    rainIntensityPct: Math.round(samples[samples.length - 1]?.rainIntensityPct || 0),
    // STRATEGY-SAFE-VALIDATE-03 (22/11/2026): `event.weather` pode ser null —
    // `null?.x ?? 24` funciona, mas `event.weather` ausente em evento recém-criado
    // já derrubou esta função. `?.` protege os dois casos.
    airTempC: event?.weather?.airTempC ?? 24,
    trackTempC: event?.weather?.trackTempC ?? 34,
    expectedRainLaps,
    expectedRainTurnPoints,
  }
  // Nublado é tratado como pista seca para o motor (sem lâmina d'água relevante)
  if (baseCondition === 'NUBLADO') weather.rainIntensityPct = 0

  // Herda tyreInventory persistido do weekendProgress do fim de semana quando existir
  const weekendProgress = (event.results as unknown as Record<string, unknown> | undefined)
    ?.weekendProgress as { tyreInventory?: Record<string, PhysicalTyreSet[]> } | undefined
  const persistedInventoryMap = weekendProgress?.tyreInventory

  const driversPreview: DriverStrategyPreview[] = playerCompetitors.map((comp) => {
    const carIndex = (comp.carIndex || 1) as 1 | 2
    const setup = carIndex === 1 ? setups.car1 : setups.car2
    const inheritedSets = persistedInventoryMap?.[comp.driverId]
    const inventory =
      inheritedSets && inheritedSets.length > 0
        ? inheritedSets.map((s) => ({ ...s }))
        : generateInitialTyreInventory(comp.driverId, carIndex)

    const startingCompound = (setup.startingTyre || 'MEDIUM') as TyreCompoundExtended
    // STARTING-TYRE-ID-01: Não forçar conjunto físico na prévia inicial; preservar se já houver ou exigir seleção
    const startSet =
      inventory.find((s) => s.compound === startingCompound && s.isAvailable) ||
      inventory.find((s) => s.compound === startingCompound)

    // Plano de stints: largada + paradas previstas (o jogador ajusta o número de paradas)
    const stopCompound = (setup.secondTyre || 'HARD') as TyreCompoundExtended
    const remainingLaps = Math.max(1, totalLaps - setup.plannedStopLap)
    // Consumo estimado por volta por composto (espelha COMPOUND_WEAR_RATE do motor interativo)
    const wearRate: Record<TyreCompoundExtended, number> = {
      SOFT: 4.5,
      MEDIUM: 2.8,
      HARD: 1.8,
      INTERMEDIATE: 3.2,
      WET: 2.5,
    }

    const firstStopLap =
      setup.plannedStopLap && setup.plannedStopLap > 3 && setup.plannedStopLap < totalLaps
        ? setup.plannedStopLap
        : Math.floor(totalLaps * 0.35)

    const finalStintWear = Math.min(100, remainingLaps * wearRate[stopCompound])
    const shouldDefault2Stops = !isSprint && (finalStintWear > 95 || totalLaps >= 52)

    const stints: StintPreviewEntry[] = []

    if (isSprint) {
      // Sprint: distância curta (~30%), sem parada obrigatória (1 stint padrão)
      const s0Set = startSet
      stints.push({
        stintIndex: 0,
        plannedStartLap: 1,
        endLap: totalLaps,
        compound: startingCompound,
        tyreSetId: s0Set?.id,
        tyreSetLabel: s0Set ? `Conjunto ${s0Set.setNumber}` : undefined,
        lifePct: s0Set?.lifePct,
        condition: s0Set?.condition,
      })
    } else if (shouldDefault2Stops) {
      // 2 paradas -> 3 stints
      const secondStopLap = Math.min(
        totalLaps - 2,
        firstStopLap + Math.max(5, Math.floor((totalLaps - firstStopLap) * 0.55)),
      )
      const s0Set = startSet
      const s1Set =
        inventory.find((s) => s.compound === stopCompound && s.isAvailable && s.id !== s0Set?.id) ||
        inventory.find((s) => s.compound === stopCompound && s.id !== s0Set?.id)
      const finishComp: TyreCompoundExtended = stopCompound === 'HARD' ? 'MEDIUM' : 'HARD'
      const s2Set =
        inventory.find(
          (s) =>
            s.compound === finishComp && s.isAvailable && s.id !== s0Set?.id && s.id !== s1Set?.id,
        ) ||
        inventory.find((s) => s.compound === finishComp && s.id !== s0Set?.id && s.id !== s1Set?.id)

      stints.push(
        {
          stintIndex: 0,
          plannedStartLap: 1,
          endLap: firstStopLap,
          compound: startingCompound,
          tyreSetId: s0Set?.id,
          tyreSetLabel: s0Set ? `Conjunto ${s0Set.setNumber}` : undefined,
          lifePct: s0Set?.lifePct,
          condition: s0Set?.condition,
        },
        {
          stintIndex: 1,
          plannedStartLap: firstStopLap,
          endLap: secondStopLap,
          compound: stopCompound,
          tyreSetId: s1Set?.id,
          tyreSetLabel: s1Set ? `Conjunto ${s1Set.setNumber}` : undefined,
          lifePct: s1Set?.lifePct,
          condition: s1Set?.condition,
        },
        {
          stintIndex: 2,
          plannedStartLap: secondStopLap,
          endLap: totalLaps,
          compound: finishComp,
          tyreSetId: s2Set?.id,
          tyreSetLabel: s2Set ? `Conjunto ${s2Set.setNumber}` : undefined,
          lifePct: s2Set?.lifePct,
          condition: s2Set?.condition,
        },
      )
    } else {
      // 1 parada -> 2 stints
      const s0Set = startSet
      const s1Set =
        inventory.find((s) => s.compound === stopCompound && s.isAvailable && s.id !== s0Set?.id) ||
        inventory.find((s) => s.compound === stopCompound && s.id !== s0Set?.id)

      stints.push(
        {
          stintIndex: 0,
          plannedStartLap: 1,
          endLap: firstStopLap,
          compound: startingCompound,
          tyreSetId: s0Set?.id,
          tyreSetLabel: s0Set ? `Conjunto ${s0Set.setNumber}` : undefined,
          lifePct: s0Set?.lifePct,
          condition: s0Set?.condition,
        },
        {
          stintIndex: 1,
          plannedStartLap: firstStopLap,
          endLap: totalLaps,
          compound: stopCompound,
          tyreSetId: s1Set?.id,
          tyreSetLabel: s1Set ? `Conjunto ${s1Set.setNumber}` : undefined,
          lifePct: s1Set?.lifePct,
          condition: s1Set?.condition,
        },
      )
    }

    const driverObj = drivers.find((d) => d.id === comp.driverId)
    const gridPos =
      event.results?.qualifyingResults?.find((q) => q.driverId === comp.driverId)?.position ??
      (comp.carIndex === 1 ? 1 : 2)

    return {
      driverId: comp.driverId,
      driverName: driverObj?.nome || comp.driverName,
      driverShort: comp.driverShort,
      carIndex,
      gridPosition: gridPos,
      startingCompound,
      startingTyreSetId: startSet?.id,
      startingTyreSetLifePct: startSet?.lifePct,
      plannedStops: stints.filter((s) => s.stintIndex > 0).length,
      paceMode: setup.aggression,
      stints,
      inventory,
    }
  })

  void playerDriverIds

  return {
    totalLaps,
    circuitName: circuit.nome,
    drivers: driversPreview,
    weather,
  }
}

/** Converte a prévia editada em um RaceStrategyPlan canônico (estado inicial do motor). */
export function buildPlanFromPreview(
  career: CareerRecord,
  event: SeasonEventRecord,
  previews: DriverStrategyPreview[],
): RaceStrategyPlan {
  return {
    careerId: career.id,
    eventId: event.id,
    confirmedAt: new Date().toISOString(),
    drivers: previews.map((p) => {
      const physicalStartingSetId = p.startingTyreSetId || p.stints[0]?.tyreSetId
      const physicalStartingCompound =
        p.stints[0]?.compound || p.startingCompound || ('MEDIUM' as TyreCompoundExtended)

      return {
        driverId: p.driverId,
        driverName: p.driverName,
        carIndex: p.carIndex,
        paceMode: p.paceMode,
        startingCompound: physicalStartingCompound,
        startingTyreSetId: physicalStartingSetId,
        stints: p.stints.map((s, idx) => ({
          stintIndex: s.stintIndex,
          plannedStartLap: s.plannedStartLap,
          compound: s.compound,
          tyreSetId: idx === 0 ? physicalStartingSetId || s.tyreSetId : s.tyreSetId,
        })) as StrategyStintPlan[],
      }
    }),
  }
}

/**
 * STARTING-TYRE-ID-01: Valida se um plano de estratégia possui seleção física obrigatória para os pilotos.
 * Planos legados humanos que possuem apenas startingCompound sem startingTyreSetId (ou stint 0 sem tyreSetId)
 * são sinalizados como necessitando de seleção física explícita.
 */
export function validateStrategyPhysicalSelection(plan: RaceStrategyPlan | undefined | null): {
  valid: boolean
  requiresSelection: boolean
  missingDrivers: Array<{ driverId: string; carIndex: 1 | 2; driverName: string }>
  message?: string
} {
  if (!plan || !Array.isArray(plan.drivers) || plan.drivers.length === 0) {
    return {
      valid: false,
      requiresSelection: true,
      missingDrivers: [],
      message: 'Nenhum plano de estratégia configurado.',
    }
  }

  const missingDrivers: Array<{ driverId: string; carIndex: 1 | 2; driverName: string }> = []
  for (const drv of plan.drivers) {
    const hasStartingSetId = Boolean(drv.startingTyreSetId || drv.stints[0]?.tyreSetId)
    if (!hasStartingSetId) {
      missingDrivers.push({
        driverId: drv.driverId,
        carIndex: drv.carIndex,
        driverName: drv.driverName,
      })
    }
  }

  if (missingDrivers.length > 0) {
    return {
      valid: false,
      requiresSelection: true,
      missingDrivers,
      message: 'Escolha o jogo de pneus que será utilizado na largada.',
    }
  }

  return {
    valid: true,
    requiresSelection: false,
    missingDrivers: [],
  }
}

/** Persiste o plano confirmado no evento (results.strategyPlan) — consumido pelo Race Engine. */
export async function persistStrategyPlan(
  event: SeasonEventRecord,
  plan: RaceStrategyPlan,
  isSprint?: boolean,
): Promise<boolean> {
  try {
    const existing = event.results || {
      raceWinnerDriverId: '',
      fastestLapDriverId: '',
      podiumDriverIds: [],
      pointsDistributed: {},
    }
    const updatePayload = isSprint
      ? {
          results: {
            ...existing,
            sprintStrategyPlan: plan,
            sprintStrategyConfirmedAt: plan.confirmedAt,
          },
        }
      : {
          results: {
            ...existing,
            strategyPlan: plan,
            strategyConfirmedAt: plan.confirmedAt,
          },
        }

    await pb.collection('season_events').update(event.id, updatePayload)
    return true
  } catch (err) {
    console.warn('Falha ao persistir plano de estratégia:', err)
    return false
  }
}

/** Carrega o plano de estratégia persistido de um evento, se houver. */
export function loadPersistedStrategyPlan(
  event: SeasonEventRecord,
  isSprint?: boolean,
): RaceStrategyPlan | undefined {
  const resultsObj = event.results as
    | { strategyPlan?: RaceStrategyPlan; sprintStrategyPlan?: RaceStrategyPlan }
    | undefined
  const plan = isSprint ? resultsObj?.sprintStrategyPlan : resultsObj?.strategyPlan
  if (plan && Array.isArray(plan.drivers) && plan.drivers.length > 0) return plan
  return undefined
}

export const raceStrategyService = {
  buildStrategyPreview,
  buildPlanFromPreview,
  persistStrategyPlan,
  loadPersistedStrategyPlan,
  validateStrategyPhysicalSelection,
}
