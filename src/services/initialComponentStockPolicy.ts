/**
 * src/services/initialComponentStockPolicy.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa B1 (POLÍTICA CANÔNICA DE ESTOQUE INICIAL).
 *
 * Política declarativa e PURA (sem I/O, sem PocketBase, sem interface) da
 * concessão do estoque inicial dos 8 componentes NÃO-PU (front_wing, rear_wing,
 * floor, diffuser, sidepods, suspension, brakes, gearbox).
 *
 * Princípios canônicos:
 * - 1 unidade INSTALADA de cada família por cockpit (Carro 1 / Carro 2).
 * - Reservas pertencem à EQUIPE (car_index = 0, sem piloto), não ao piloto.
 * - Especificação original V1 (spec_level = 'V1', level = 1).
 * - Identificação física única: serial determinístico sem duplicidade.
 * - Integridade inicial 100%, quilometragem zero, histórico individual vazio.
 * - Isolamento por carreira, equipe e temporada (escopo do serial e da marcação).
 * - Concessão UMA VEZ por temporada: idempotente (reexecutar não duplica).
 * - Ausência de reserva disponível NÃO autoriza criação automática de peça:
 *   distinguir INICIALIZAÇÃO de temporada de REPOSIÇÃO operacional.
 * - Compatibilidade: unidades legadas (sem spec_level) NUNCA são classificadas
 *   automaticamente como V1 e nunca recebem peças gratuitas retroativas.
 *
 * ATIVAÇÃO: esta rodada NÃO altera a inicialização de carreiras existentes —
 * a chamada efetiva será coordenada com a fabricação (etapa futura). Nenhuma
 * função aqui toca dados reais; o consumidor futuro injeta o repositório.
 */

import {
  CHASSIS_COMPONENT_INITIAL_STOCK,
  type ChassisComponentCostKey,
} from '@/config/economyComponentCosts'
import type { ComponentType } from '@/services/teamManagement'

/** Famílias não-PU cobertas pela política de estoque inicial (sem 'engine'). */
export const INITIAL_STOCK_COMPONENT_TYPES: readonly ChassisComponentCostKey[] = [
  'floor',
  'diffuser',
  'brakes',
  'front_wing',
  'rear_wing',
  'gearbox',
  'sidepods',
  'suspension',
]

/** Especificação canônica de uma unidade recém-concedida (Etapa B1). */
export type ComponentSpecVersion = 'V1'

/** Escopo único de concessão: uma execução por carreira + equipe + temporada. */
export interface InitialStockGrantScope {
  careerId: string
  teamId: string
  seasonYear: number
}

/** Identificação física do cockpit para as unidades instaladas. */
export interface CockpitBinding {
  carIndex: 1 | 2
  driverId?: string
}

/** Entrada de concessão pronta para persistência pelo consumidor futuro. */
export interface InitialStockUnitDraft {
  career_id: string
  user_id: string
  team_id: string
  car_index: number
  component_type: ComponentType
  component_name: string
  level: number
  condition_pct: number
  physical_serial: string
  season_year: number
  driver_id: string
  manufacturer_id: string
  status: 'ACTIVE_INSTALLED' | 'AVAILABLE_BENCH'
  mileage_km: number
  penalty_incurred: boolean
  is_installed: boolean
  spec_level: ComponentSpecVersion
  usage_history: []
  installation_history: Array<{
    car_index: number
    action: 'INITIAL_INSTALL' | 'BENCH_ALLOCATION'
    timestamp: string
    reason: string
  }>
}

export interface InitialStockGrantPlan {
  /** Unidades instaladas (2 por família, uma por cockpit). */
  installed: InitialStockUnitDraft[]
  /** Reservas da equipe (car_index 0, sem piloto). */
  reserves: InitialStockUnitDraft[]
  /** Marcação única de concessão (idempotência), pronta para persistir. */
  grantLedgerEntry: {
    scope_key: string
    action: 'INITIAL_STOCK_GRANT'
    timestamp: string
    totals: { installed: number; reserves: number; physical: number; reserveNominalCost: number }
  }
}

export class InitialStockPolicyError extends Error {}

/** Chave canônica de escopo de concessão (idempotência por carreira/equipe/temporada). */
export function buildInitialStockGrantScopeKey(scope: InitialStockGrantScope): string {
  return `INITIAL_STOCK_${scope.careerId}_${scope.teamId}_${scope.seasonYear}`
}

/** Serial físico determinístico e único por escopo + família + unidade. */
export function buildInitialStockUnitSerial(params: {
  scope: InitialStockGrantScope
  componentType: ChassisComponentCostKey
  kind: 'INSTALLED' | 'RESERVE'
  unitNumber: number
}): string {
  const shortId = params.scope.careerId.substring(0, 8)
  const teamCode = params.scope.teamId.substring(0, 6).toUpperCase()
  const typeCode = params.componentType.toUpperCase()
  const suffix = params.kind === 'INSTALLED' ? `C${params.unitNumber}` : `R${params.unitNumber}`
  return `PART-${shortId}-${params.scope.seasonYear}-${teamCode}-${typeCode}-${suffix}`
}

/** Nome canônico pt-BR de exibição por família (sem tocar a UI nesta rodada). */
export const INITIAL_STOCK_COMPONENT_LABELS: Record<ChassisComponentCostKey, string> = {
  floor: 'Assoalho Venturi',
  diffuser: 'Difusor Traseiro',
  brakes: 'Sistema de Freios Carbono',
  front_wing: 'Asa Dianteira',
  rear_wing: 'Asa Traseira',
  gearbox: 'Transmissão & Câmbio 8 Velocidades',
  sidepods: 'Laterais & Radiadores',
  suspension: 'Suspensão Pushrod',
}

function buildUnitDraft(params: {
  scope: InitialStockGrantScope
  userId: string
  componentType: ChassisComponentCostKey
  kind: 'INSTALLED' | 'RESERVE'
  unitNumber: number
  carIndex: number
  driverId: string
  timestamp: string
}): InitialStockUnitDraft {
  const { scope, componentType, kind, carIndex } = params
  const label = INITIAL_STOCK_COMPONENT_LABELS[componentType]
  const isInstalled = kind === 'INSTALLED'
  return {
    career_id: scope.careerId,
    user_id: params.userId,
    team_id: scope.teamId,
    car_index: carIndex,
    component_type: componentType as ComponentType,
    component_name: isInstalled ? `${label} C${carIndex}` : `${label} Reserva`,
    level: 1,
    condition_pct: 100,
    physical_serial: buildInitialStockUnitSerial({
      scope,
      componentType,
      kind,
      unitNumber: params.unitNumber,
    }),
    season_year: scope.seasonYear,
    driver_id: params.driverId,
    manufacturer_id: scope.teamId,
    status: isInstalled ? 'ACTIVE_INSTALLED' : 'AVAILABLE_BENCH',
    mileage_km: 0,
    penalty_incurred: false,
    is_installed: isInstalled,
    spec_level: 'V1',
    usage_history: [],
    installation_history: [
      {
        car_index: carIndex,
        action: isInstalled ? 'INITIAL_INSTALL' : 'BENCH_ALLOCATION',
        timestamp: params.timestamp,
        reason: isInstalled
          ? `Estoque inicial Etapa B1: ${label} montada no cockpit C${carIndex} (especificação V1)`
          : `Estoque inicial Etapa B1: ${label} reserva vinculada à equipe (especificação V1)`,
      },
    ],
  }
}

/**
 * Plano puro de concessão do estoque inicial por escopo (carreira/equipe/temporada).
 * Não tem efeito colateral: o consumidor futuro decide como persistir.
 */
export function planInitialStockGrant(params: {
  scope: InitialStockGrantScope
  userId: string
  cockpits: [CockpitBinding, CockpitBinding]
  timestamp?: string
}): InitialStockGrantPlan {
  const { scope, userId, cockpits } = params
  if (!scope.careerId || !scope.teamId) {
    throw new InitialStockPolicyError(
      'Escopo inválido: carreira e equipe são obrigatórios para a concessão do estoque inicial.',
    )
  }
  const installed: InitialStockUnitDraft[] = []
  const reserves: InitialStockUnitDraft[] = []
  const timestamp = params.timestamp ?? new Date().toISOString()

  for (const componentType of INITIAL_STOCK_COMPONENT_TYPES) {
    const entry = CHASSIS_COMPONENT_INITIAL_STOCK[componentType]
    if (entry.installedPerTeam !== cockpits.length) {
      throw new InitialStockPolicyError(
        `Família ${componentType}: instaladas por equipe (${entry.installedPerTeam}) divergem dos cockpits informados (${cockpits.length}).`,
      )
    }
    cockpits.forEach((cockpit, idx) => {
      installed.push(
        buildUnitDraft({
          scope,
          userId,
          componentType,
          kind: 'INSTALLED',
          unitNumber: idx + 1,
          carIndex: cockpit.carIndex,
          driverId: cockpit.driverId || '',
          timestamp,
        }),
      )
    })
    for (let r = 1; r <= entry.reserveTotal; r++) {
      reserves.push(
        buildUnitDraft({
          scope,
          userId,
          componentType,
          kind: 'RESERVE',
          unitNumber: r,
          carIndex: 0,
          driverId: '',
          timestamp,
        }),
      )
    }
  }

  const reserveNominalCost = reserves.reduce(
    (acc, unit) =>
      acc +
      CHASSIS_COMPONENT_INITIAL_STOCK[unit.component_type as ChassisComponentCostKey]
        .fabricationCost,
    0,
  )

  return {
    installed,
    reserves,
    grantLedgerEntry: {
      scope_key: buildInitialStockGrantScopeKey(scope),
      action: 'INITIAL_STOCK_GRANT',
      timestamp,
      totals: {
        installed: installed.length,
        reserves: reserves.length,
        physical: installed.length + reserves.length,
        reserveNominalCost,
      },
    },
  }
}

/**
 * Verificação de idempotência: dada a lista de unidades já existentes no escopo,
 * decide se a concessão já foi executada e o que falta conceder.
 */
export interface ExistingStockUnit {
  id?: string
  component_type: string
  physical_serial?: string
  is_installed?: boolean
  spec_level?: string
  condition_pct?: number
  mileage_km?: number
}

export interface IdempotencyAssessment {
  alreadyGranted: boolean
  missingInstalledByType: Partial<Record<ChassisComponentCostKey, number>>
  missingReservesByType: Partial<Record<ChassisComponentCostKey, number>>
  existingSerials: Set<string>
}

export function assessInitialStockIdempotency(params: {
  scope: InitialStockGrantScope
  existingUnits: ExistingStockUnit[]
}): IdempotencyAssessment {
  const { scope, existingUnits } = params
  const scoped = existingUnits.filter(
    (u) =>
      u.component_type !== 'engine' &&
      typeof u.physical_serial === 'string' &&
      u.physical_serial.startsWith(`PART-${scope.careerId.substring(0, 8)}-${scope.seasonYear}`),
  )
  const existingSerials = new Set(
    existingUnits.map((u) => u.physical_serial).filter((s): s is string => typeof s === 'string'),
  )

  const missingInstalledByType: Partial<Record<ChassisComponentCostKey, number>> = {}
  const missingReservesByType: Partial<Record<ChassisComponentCostKey, number>> = {}

  for (const componentType of INITIAL_STOCK_COMPONENT_TYPES) {
    const entry = CHASSIS_COMPONENT_INITIAL_STOCK[componentType]
    const scopedType = scoped.filter((u) => u.component_type === componentType)
    const installedCount = scopedType.filter((u) => u.is_installed).length
    const reserveCount = scopedType.filter((u) => !u.is_installed).length
    const missingInstalled = Math.max(0, entry.installedPerTeam - installedCount)
    const missingReserves = Math.max(0, entry.reserveTotal - reserveCount)
    if (missingInstalled > 0) missingInstalledByType[componentType] = missingInstalled
    if (missingReserves > 0) missingReservesByType[componentType] = missingReserves
  }

  const alreadyGranted =
    Object.keys(missingInstalledByType).length === 0 &&
    Object.keys(missingReservesByType).length === 0

  return { alreadyGranted, missingInstalledByType, missingReservesByType, existingSerials }
}

/**
 * Resultado da tentativa de REPORTE operacional a partir do estoque de reservas.
 * NUNCA cria peça automaticamente: ausência de reserva disponível é falha
 * explícita (reposição é um comando operacional pago, não a inicialização).
 */
export interface ReserveClaimResult {
  claimed: boolean
  reason: 'RESERVE_CLAIMED' | 'NO_RESERVE_AVAILABLE' | 'DUPLICATE_SERIAL_REFUSED'
  unit?: ExistingStockUnit & { id: string }
}

/**
 * Avalia a requisição de reposição contra o estoque de reservas atual da equipe.
 * A decisão de cobrar e persistir cabe ao consumidor (fluxos existentes) — aqui
 * apenas a política é aplicada: reserva própria da equipe pode ser reivindicada;
 * estoque esgotado não autoriza criação gratuita de peça.
 */
export function tryClaimReserveFromStock(params: {
  scope: InitialStockGrantScope
  componentType: ChassisComponentCostKey
  benchUnits: ExistingStockUnit[]
  requestedSerial?: string
}): ReserveClaimResult {
  const { componentType, benchUnits, requestedSerial } = params
  // Nunca reivindicar uma unidade já referenciada pela requisição (serial único).
  const duplicates = benchUnits.filter(
    (u) => requestedSerial && u.physical_serial === requestedSerial,
  )
  if (duplicates.length > 0) {
    return { claimed: false, reason: 'DUPLICATE_SERIAL_REFUSED' }
  }
  // Reserva candidata: unidade da família no banco (AVAILABLE_BENCH), própria do
  // escopo (carreira/temporada) — reservas pertencem à EQUIPE, não ao piloto.
  const candidate = benchUnits.find(
    (u) =>
      u.component_type === componentType &&
      !u.is_installed &&
      (u.physical_serial || '').startsWith(
        `PART-${params.scope.careerId.substring(0, 8)}-${params.scope.seasonYear}`,
      ),
  )
  if (!candidate || !candidate.id) {
    return { claimed: false, reason: 'NO_RESERVE_AVAILABLE' }
  }
  return {
    claimed: true,
    reason: 'RESERVE_CLAIMED',
    unit: candidate as ExistingStockUnit & { id: string },
  }
}
