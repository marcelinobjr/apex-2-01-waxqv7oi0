/**
 * src/services/physicalComponentInventory.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa B2 (FUNDAMENTOS DO INVENTÁRIO FÍSICO
 * COMPARTILHADO — componentes NÃO-PU).
 *
 * Camada PURA de organização e consulta do inventário físico compartilhado dos
 * 8 componentes de chassi & transmissão (front_wing, rear_wing, floor, diffuser,
 * sidepods, suspension, brakes, gearbox), sobre os registros EXISTENTES da
 * coleção car_components — sem segunda coleção, sem I/O, sem efeitos colaterais
 * e sem interface: o consumidor injeta os registros já lidos (ex. via
 * teamManagementService.getCarComponents, mesma leitura da TeamCarPage).
 *
 * Princípios desta rodada (B2):
 * - Power Units (engine) ficam FORA do estoque compartilhado — regidas pela
 *   cota PU própria (PowerUnitsPanel), nunca classificadas aqui.
 * - NENHUMA peça é classificada como disponível só porque não está instalada:
 *   a disponibilidade física exige estado e integridade reais (status +
 *   condition_pct), nunca ausência de instalação.
 * - Unidades de origem técnica desconhecida (legadas, sem spec_level) NUNCA
 *   recebem V1 automático — a especificação é lida como está.
 * - Nada aqui cria, muta ou move registros: a elegibilidade é FÍSICA; a
 *   autorização OPERACIONAL (quem pode executar a troca, quando e a que custo)
 *   pertence aos fluxos existentes e à futura etapa E (fabricação).
 * - Sem fabricação nesta rodada: nenhuma função inventa unidades em produção.
 * - Preserva integridade, quilometragem, serial, histórico e versão existentes.
 */

import {
  CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS,
  type ChassisComponentCostKey,
} from '@/config/economyComponentCosts'
import type { CarComponentRecord, ComponentType } from '@/services/teamManagement'

/** Famílias não-PU do estoque compartilhado (sem 'engine'). */
export const PHYSICAL_INVENTORY_COMPONENT_TYPES: readonly ChassisComponentCostKey[] = [
  'floor',
  'diffuser',
  'brakes',
  'front_wing',
  'rear_wing',
  'gearbox',
  'sidepods',
  'suspension',
]

/** Status operacional canônico do select de car_components (sem ARCHIVED). */
export type PhysicalComponentOperationalStatus =
  | 'ACTIVE_INSTALLED'
  | 'AVAILABLE_BENCH'
  | 'MAINTENANCE'
  | 'RETIRED'

/** Integridade mínima (em %) para a unidade ser fisicamente utilizável. */
export const PHYSICAL_INVENTORY_MIN_CONDITION_PCT = 25

/** Categoria de organização do inventário físico. */
export type PhysicalInventoryCategory =
  | 'INSTALLED_CAR_1'
  | 'INSTALLED_CAR_2'
  | 'AVAILABLE_STOCK'
  | 'UNAVAILABLE'
  | 'RETIRED'
  | 'ARCHIVED'

export const PHYSICAL_INVENTORY_CATEGORY_LABELS: Record<PhysicalInventoryCategory, string> = {
  INSTALLED_CAR_1: 'Instalado no Carro 1',
  INSTALLED_CAR_2: 'Instalado no Carro 2',
  AVAILABLE_STOCK: 'Disponível em estoque',
  UNAVAILABLE: 'Indisponível ou avariado',
  RETIRED: 'Aposentado',
  ARCHIVED: 'Arquivado',
}

/** Entrada canônica do inventário físico — espelha o registro real, sem mutar. */
export interface PhysicalInventoryUnit {
  id: string
  careerId: string
  teamId: string
  componentType: ComponentType
  componentName: string
  level: number
  conditionPct: number
  serial: string
  seasonYear: number
  carIndex: number
  driverId: string
  isInstalled: boolean
  status: PhysicalComponentOperationalStatus | undefined
  mileageKm: number
  /** Especificação técnica quando existente (NUNCA inferida para legados). */
  specLevel: string | undefined
  category: PhysicalInventoryCategory
  usageHistory: unknown[]
  installationHistory: unknown[]
}

/**
 * Aceita o registro real de car_components (CarComponentRecord) ou qualquer
 * objeto com o mesmo formato — a camada é pura e não exige PocketBase.
 */
export type PhysicalComponentInput = Pick<
  CarComponentRecord,
  'component_type' | 'career_id' | 'team_id'
> &
  Partial<Omit<CarComponentRecord, 'component_type' | 'career_id' | 'team_id'>> & {
    /** Especificação técnica quando presente no registro (nunca inferida aqui). */
    spec_level?: string
  }
/** Classe de erro canônica da camada (mensagens em pt-BR, sem erro cru). */
export class PhysicalInventoryError extends Error {}

function isPowerUnit(componentType: string): boolean {
  return componentType === 'engine'
}

/**
 * Classificação de UMA unidade, sem estado global:
 * - Instalada → cockpit pelo car_index (1/2); engine NUNCA entra aqui (fora do estoque).
 * - RETIRED  → aposentada (nunca disponível, mesmo que integridade alta).
 * - Sem status e não instalada → tratada como ARQUIVADA (registro legado de
 *   transição de temporada sem campo status — conservador por padrão).
 * - MAINTENANCE, condição ≤ limite ou is_installed inconsistente → indisponível.
 * - Restante (AVAILABLE_BENCH operacional) → disponível em estoque.
 * NÃO classificar peça como disponível só porque não está instalada.
 */
export function classifyPhysicalUnit(unit: PhysicalComponentInput): PhysicalInventoryCategory {
  const type = unit.component_type
  if (!type || typeof type !== 'string') {
    throw new PhysicalInventoryError('Registro de componente sem component_type válido.')
  }
  if (isPowerUnit(type)) {
    throw new PhysicalInventoryError(
      'Power Unit (engine) pertence ao módulo de PUs e não é organizada pelo estoque compartilhado de chassi & transmissão.',
    )
  }
  const status = unit.status as PhysicalComponentOperationalStatus | undefined
  const isInstalled = unit.is_installed === true
  const condition = typeof unit.condition_pct === 'number' ? unit.condition_pct : 0

  if (isInstalled) {
    if (unit.car_index === 2) return 'INSTALLED_CAR_2'
    return 'INSTALLED_CAR_1'
  }
  if (status === 'RETIRED') return 'RETIRED'
  // Registro legado sem status e sem instalação: arquivado por padrão (não disponível).
  if (!status) return 'ARCHIVED'
  if (status === 'MAINTENANCE') return 'UNAVAILABLE'
  if (condition <= PHYSICAL_INVENTORY_MIN_CONDITION_PCT) return 'UNAVAILABLE'
  return 'AVAILABLE_STOCK'
}

/** Organiza registros reais nas 6 categorias, com totais e preservação de dados. */
export function organizePhysicalInventory(params: {
  records: PhysicalComponentInput[]
  /** Escopo opcional de consulta — filtra ANTES de classificar (defesa extra além da query). */
  careerId?: string
  teamId?: string
  seasonYear?: number
}): {
  installedCar1: PhysicalInventoryUnit[]
  installedCar2: PhysicalInventoryUnit[]
  available: PhysicalInventoryUnit[]
  unavailable: PhysicalInventoryUnit[]
  retired: PhysicalInventoryUnit[]
  archived: PhysicalInventoryUnit[]
  /** PUs recebidas na entrada, excluídas do estoque compartilhado (informacional). */
  excludedPowerUnits: number
  totals: {
    physical: number
    installedCar1: number
    installedCar2: number
    available: number
    unavailable: number
    retired: number
    archived: number
  }
} {
  const buckets: Record<PhysicalInventoryCategory, PhysicalInventoryUnit[]> = {
    INSTALLED_CAR_1: [],
    INSTALLED_CAR_2: [],
    AVAILABLE_STOCK: [],
    UNAVAILABLE: [],
    RETIRED: [],
    ARCHIVED: [],
  }

  let excludedPowerUnits = 0
  for (const raw of params.records) {
    if (params.careerId !== undefined && raw.career_id !== params.careerId) continue
    if (params.teamId !== undefined && raw.team_id !== params.teamId) continue
    if (params.seasonYear !== undefined && (raw.season_year ?? 0) !== params.seasonYear) continue
    if (isPowerUnit(String(raw.component_type))) {
      excludedPowerUnits++
      continue
    }

    const category = classifyPhysicalUnit(raw)
    const unit: PhysicalInventoryUnit = {
      id: raw.id ?? '',
      careerId: raw.career_id,
      teamId: raw.team_id,
      componentType: raw.component_type,
      componentName: raw.component_name ?? '',
      level: raw.level ?? 1,
      conditionPct: raw.condition_pct ?? 0,
      serial: raw.physical_serial ?? '',
      seasonYear: raw.season_year ?? 0,
      carIndex: raw.car_index ?? 0,
      driverId: raw.driver_id ?? '',
      isInstalled: raw.is_installed === true,
      status: raw.status as PhysicalComponentOperationalStatus | undefined,
      mileageKm: raw.mileage_km ?? 0,
      // Origem técnica desconhecida permanece desconhecida — sem V1 automático.
      specLevel: raw.spec_level,
      category,
      usageHistory: Array.isArray(raw.usage_history) ? raw.usage_history : [],
      installationHistory: Array.isArray(raw.installation_history) ? raw.installation_history : [],
    }
    buckets[category].push(unit)
  }

  return {
    installedCar1: buckets.INSTALLED_CAR_1,
    installedCar2: buckets.INSTALLED_CAR_2,
    available: buckets.AVAILABLE_STOCK,
    unavailable: buckets.UNAVAILABLE,
    retired: buckets.RETIRED,
    archived: buckets.ARCHIVED,
    excludedPowerUnits,
    totals: {
      physical:
        buckets.INSTALLED_CAR_1.length +
        buckets.INSTALLED_CAR_2.length +
        buckets.AVAILABLE_STOCK.length +
        buckets.UNAVAILABLE.length +
        buckets.RETIRED.length +
        buckets.ARCHIVED.length,
      installedCar1: buckets.INSTALLED_CAR_1.length,
      installedCar2: buckets.INSTALLED_CAR_2.length,
      available: buckets.AVAILABLE_STOCK.length,
      unavailable: buckets.UNAVAILABLE.length,
      retired: buckets.RETIRED.length,
      archived: buckets.ARCHIVED.length,
    },
  }
}

/** Motivo canônico de inelegibilidade física (pt-BR, terminologia APEX). */
export type PhysicalEligibilityRejectionReason =
  | 'CAREER_MISMATCH'
  | 'TEAM_MISMATCH'
  | 'SEASON_MISMATCH'
  | 'FAMILY_MISMATCH'
  | 'PHYSICALLY_UNAVAILABLE'
  | 'SIMULTANEOUS_INSTALL_REFUSED'

/**
 * Elegibilidade FÍSICA de uma unidade do estoque compartilhado para equipar
 * um cockpit da mesma equipe. NÃO autoriza operação: transferências entre
 * cockpits não estão ativas nesta rodada; a decisão de cobrar e persistir
 * pertence aos fluxos existentes/etapa futura.
 */
export interface SharedStockPhysicalEligibility {
  eligible: boolean
  rejectionReason?: PhysicalEligibilityRejectionReason
  rejectionMessage?: string
}

export interface SharedStockPhysicalTarget {
  careerId: string
  teamId: string
  seasonYear: number
  componentType: ChassisComponentCostKey
  /** Carro de destino (1 ou 2). */
  targetCarIndex: 1 | 2
}

const REJECTION_MESSAGES: Record<PhysicalEligibilityRejectionReason, string> = {
  CAREER_MISMATCH: 'Unidade pertence a outra carreira.',
  TEAM_MISMATCH: 'Unidade pertence a outra equipe.',
  SEASON_MISMATCH: 'Unidade de outra temporada — incompatível com o cockpit de destino.',
  FAMILY_MISMATCH: 'Unidade é de outra família de componente.',
  PHYSICALLY_UNAVAILABLE:
    'Unidade indisponível fisicamente (instalada, avariada, aposentada ou arquivada).',
  SIMULTANEOUS_INSTALL_REFUSED:
    'Unidade já instalada no outro cockpit — instalação simultânea não é permitida.',
}

/** A unidade está fisicamente apta a sair do estoque (não instalada e utilizável)? */
function isPhysicallyAvailableUnit(unit: PhysicalInventoryUnit): boolean {
  if (unit.isInstalled) return false
  if (unit.category !== 'AVAILABLE_STOCK') return false
  if (unit.componentType === 'engine') return false
  return true
}

/**
 * Avalia a elegibilidade FÍSICA de uma unidade do estoque compartilhado.
 * A unidade é livre para qualquer um dos DOIS carros da MESMA equipe, desde que:
 * - mesma carreira, mesma equipe, temporada compatível e família correta;
 * - disponibilidade física real (estado e integridade, não só "não instalada");
 * - sem instalação simultânea em outro cockpit (o registro de destino não pode
 *   apontar para uma unidade já montada no carro vizinho).
 */
export function assessSharedStockPhysicalEligibility(params: {
  unit: PhysicalInventoryUnit
  target: SharedStockPhysicalTarget
  /** Registro atualmente instalado no cockpit de DESTINO (quando houver). */
  currentlyInstalledInTarget?: PhysicalComponentInput | null
  /** Registro atualmente instalado no OUTRO cockpit (quando houver). */
  currentlyInstalledInOtherCockpit?: PhysicalComponentInput | null
}): SharedStockPhysicalEligibility {
  const { unit, target, currentlyInstalledInTarget, currentlyInstalledInOtherCockpit } = params
  if (unit.careerId !== target.careerId) {
    return {
      eligible: false,
      rejectionReason: 'CAREER_MISMATCH',
      rejectionMessage: REJECTION_MESSAGES.CAREER_MISMATCH,
    }
  }
  if (unit.teamId !== target.teamId) {
    return {
      eligible: false,
      rejectionReason: 'TEAM_MISMATCH',
      rejectionMessage: REJECTION_MESSAGES.TEAM_MISMATCH,
    }
  }
  if (unit.seasonYear !== target.seasonYear) {
    return {
      eligible: false,
      rejectionReason: 'SEASON_MISMATCH',
      rejectionMessage: REJECTION_MESSAGES.SEASON_MISMATCH,
    }
  }
  if (unit.componentType !== target.componentType) {
    return {
      eligible: false,
      rejectionReason: 'FAMILY_MISMATCH',
      rejectionMessage: REJECTION_MESSAGES.FAMILY_MISMATCH,
    }
  }
  if (!isPhysicallyAvailableUnit(unit)) {
    return {
      eligible: false,
      rejectionReason: 'PHYSICALLY_UNAVAILABLE',
      rejectionMessage: REJECTION_MESSAGES.PHYSICALLY_UNAVAILABLE,
    }
  }
  // Instalação simultânea no mesmo cockpit de destino: recusa explícita.
  if (currentlyInstalledInTarget && currentlyInstalledInTarget.id === unit.id) {
    return {
      eligible: false,
      rejectionReason: 'SIMULTANEOUS_INSTALL_REFUSED',
      rejectionMessage: REJECTION_MESSAGES.SIMULTANEOUS_INSTALL_REFUSED,
    }
  }
  // Peça instalada no outro cockpit NUNCA pode ser reivindicada pelo estoque.
  if (currentlyInstalledInOtherCockpit && currentlyInstalledInOtherCockpit.id === unit.id) {
    return {
      eligible: false,
      rejectionReason: 'SIMULTANEOUS_INSTALL_REFUSED',
      rejectionMessage: REJECTION_MESSAGES.SIMULTANEOUS_INSTALL_REFUSED,
    }
  }
  return { eligible: true }
}

/** Indicadores consolidados do estoque compartilhado (preparação de interface). */
export interface PhysicalInventoryIndicators {
  /** Total de unidades físicas NÃO-PU organizadas. */
  physicalTotal: number
  installedCar1Total: number
  installedCar2Total: number
  availableTotal: number
  unavailableTotal: number
  retiredTotal: number
  archivedTotal: number
  /** Total disponível POR FAMÍLIA (aposentadas/arquivadas não contam). */
  availableByFamily: Record<ChassisComponentCostKey, number>
  /** Total de unidades POR ESPECIFICAÇÃO técnica quando existente (sem inferir). */
  countBySpecLevel: Record<string, number>
  /**
   * Custo NOMINAL de FABRICAÇÃO das reservas disponíveis — referencia o preço
   * canônico da etapa B1; NÃO é custo de revisão, substituição ou valor
   * contábil efetivamente pago (que é histórico e pertence ao ledger).
   */
  availableReserveNominalFabricationCost: number
  /** Custo nominal por família das reservas disponíveis. */
  availableReserveNominalCostByFamily: Record<ChassisComponentCostKey, number>
}

/** Consolida indicadores a partir do inventário já organizado (sem nova leitura). */
export function buildPhysicalInventoryIndicators(
  inventory: ReturnType<typeof organizePhysicalInventory>,
): PhysicalInventoryIndicators {
  const availableByFamily = Object.fromEntries(
    PHYSICAL_INVENTORY_COMPONENT_TYPES.map((t) => [t, 0]),
  ) as Record<ChassisComponentCostKey, number>
  const availableReserveNominalCostByFamily = Object.fromEntries(
    PHYSICAL_INVENTORY_COMPONENT_TYPES.map((t) => [t, 0]),
  ) as Record<ChassisComponentCostKey, number>
  const countBySpecLevel: Record<string, number> = {}

  for (const unit of inventory.available) {
    const family = unit.componentType as ChassisComponentCostKey
    if (!(family in availableByFamily)) continue
    availableByFamily[family]++
    availableReserveNominalCostByFamily[family] +=
      CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[family]
    const specKey =
      typeof unit.specLevel === 'string' && unit.specLevel !== ''
        ? unit.specLevel
        : 'SEM_ESPECIFICACAO'
    countBySpecLevel[specKey] = (countBySpecLevel[specKey] ?? 0) + 1
  }

  return {
    physicalTotal: inventory.totals.physical,
    installedCar1Total: inventory.totals.installedCar1,
    installedCar2Total: inventory.totals.installedCar2,
    availableTotal: inventory.totals.available,
    unavailableTotal: inventory.totals.unavailable,
    retiredTotal: inventory.totals.retired,
    archivedTotal: inventory.totals.archived,
    availableByFamily,
    countBySpecLevel,
    availableReserveNominalFabricationCost: Object.values(
      availableReserveNominalCostByFamily,
    ).reduce((acc, n) => acc + n, 0),
    availableReserveNominalCostByFamily,
  }
}
