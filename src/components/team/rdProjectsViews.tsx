import pb from '@/lib/pocketbase/client'
import {
  listSpecifications,
  translateSpecificationPersistenceError,
  type ComponentSpecificationRecord,
} from '@/services/componentSpecificationPersistence'
import { technicalImageUrl } from '@/services/assetsResolver'
import {
  CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS,
  type ChassisComponentCostKey,
} from '@/config/economyComponentCosts'

export type { ComponentSpecificationRecord }

export type RdVersionsStatus = 'loading' | 'ready' | 'empty' | 'error'

export interface RdVersionsState {
  status: RdVersionsStatus
  specs: ComponentSpecificationRecord[]
  errorMessage: string
}

const INITIAL_STATE: RdVersionsState = {
  status: 'loading',
  specs: [],
  errorMessage: '',
}

export function formatCost(value: number): string {
  return `Cr$ ${value.toLocaleString('pt-BR')}`
}

export function attributeLabel(key: string): string {
  return (
    SPECIFICATION_ATTRIBUTE_LABELS[key] ??
    rdTargetComponentLabels[key as ChassisComponentCostKey] ??
    key
  )
}

/**
 * Mapeia o registro bruto (snake_case) da coleção component_specifications
 * para a forma de apresentação usada nesta interface — sem inferências:
 * os dados vêm exatamente como o backend os gravou (D2-A).
 */
export function toViewSpec(record: ComponentSpecificationRecord) {
  const costKey = record.component_type as ChassisComponentCostKey
  const referenceCost = CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[costKey]
  return {
    id: record.id,
    familyKey: costKey,
    familyLabel: SPECIFICATION_FAMILY_LABELS[costKey] ?? record.component_label ?? costKey,
    versionLabel: record.version_label,
    versionNumber: record.version_number,
    originProjectId: record.origin_project_id,
    releaseState: record.release_state,
    releaseStateLabel:
      SPECIFICATION_RELEASE_STATE_LABELS[record.release_state] ?? record.release_state,
    technicalResult: record.technical_result ?? null,
    technicalResultText: describeTechnicalResult(record.technical_result),
    fabricationCost:
      typeof record.unit_fabrication_cost === 'number' && record.unit_fabrication_cost > 0
        ? record.unit_fabrication_cost
        : referenceCost,
    fabricationCostSource:
      typeof record.unit_fabrication_cost === 'number' && record.unit_fabrication_cost > 0
        ? 'spec'
        : referenceCost != null
          ? 'reference'
          : 'unavailable',
    imageUrl: technicalImageUrl(costKey),
    created: record.created,
  }
}

export function describeTechnicalResult(result: Record<string, unknown> | null): string {
  if (!result || typeof result !== 'object') return ''
  return Object.entries(result)
    .map(([key, value]) => {
      const label = attributeLabel(key)
      const numeric = typeof value === 'number' ? value : Number(value)
      const valueText =
        Number.isFinite(numeric) && typeof value !== 'boolean'
          ? numeric > 0 && numeric <= 1
            ? `+${(numeric * 100).toFixed(1).replace('.', ',')}%`
            : numeric.toLocaleString('pt-BR', { maximumFractionDigits: 3 })
          : String(value)
      return `${label}: ${valueText}`
    })
    .join(' · ')
}

const EMPTY_RETRY_STATE: RdVersionsState = {
  status: 'ready',
  specs: [],
  errorMessage: '',
}

/** Consulta REAL da coleção component_specifications (sem dados fictícios). */
export async function fetchCareerSpecifications(params: {
  careerId: string
  teamId?: string
  seasonYear?: number
}): Promise<RdVersionsState> {
  try {
    const specs = await listSpecifications({
      careerId: params.careerId,
      teamId: params.teamId,
      seasonYear: params.seasonYear,
      sort: '-created',
    })
    if (specs.length === 0) {
      return { status: 'empty', specs: [], errorMessage: '' }
    }
    return { status: 'ready', specs, errorMessage: '' }
  } catch (err) {
    return {
      status: 'error',
      specs: [],
      errorMessage: translateSpecificationPersistenceError(err),
    }
  }
}

/** Flag do ambiente consultada no backend — NUNCA a constante local. */
export async function fetchSpecificationsActivation(): Promise<{
  ok: boolean
  enabled: boolean
  reason?: string
}> {
  try {
    const res = (await pb.send('/backend/v1/rd/specifications/activation', {
      method: 'GET',
    })) as { ok?: boolean; enabled?: boolean; reason?: string }
    return {
      ok: res?.ok === true,
      enabled: res?.enabled === true,
      reason: typeof res?.reason === 'string' ? res.reason : undefined,
    }
  } catch {
    return { ok: false, enabled: false, reason: 'indisponível' }
  }
}
