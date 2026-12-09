import pb from '@/lib/pocketbase/client'
import {
  listSpecifications,
  translateSpecificationPersistenceError,
  type ComponentSpecificationRecord,
} from '@/services/componentSpecificationPersistence'
import { RD_ATTRIBUTE_LABELS } from '@/data/rdConfig'
import { buildAssetUrl } from '@/services/assetsResolver'
import { SPECIFICATION_RELEASE_STATE_LABELS } from '@/services/componentSpecificationRegistry'
import { INITIAL_STOCK_COMPONENT_LABELS } from '@/services/initialComponentStockPolicy'
import {
  CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS,
  type ChassisComponentCostKey,
} from '@/config/economyComponentCosts'

export type { ComponentSpecificationRecord }

/**
 * Caminho canônico da imagem técnica da família na pasta `estruturas/` do repo
 * canônico de assets (APEX-ASSET-CANON-01). Grafia conforme a pasta real:
 * F1A-VIS-06B-R2 confirmou via API do GitHub que o arquivo da suspensão se
 * chama "suspensão.jpg" (minúscula, com acento) — "Suspensao.jpg" não existe
 * nos dois repositórios (404 nas duas origens).
 */
const SPECIFICATION_FAMILY_IMAGE_PATHS: Record<ChassisComponentCostKey, string> = {
  floor: 'estruturas/Assoalho.jpg',
  diffuser: 'estruturas/Difusor_traseiro.jpg',
  brakes: 'estruturas/Freio.jpg',
  front_wing: 'estruturas/Asa_Dianteira.jpg',
  rear_wing: 'estruturas/Asa_Traseira.jpg',
  gearbox: 'estruturas/Transmissao.jpg',
  sidepods: 'estruturas/Laterais.jpg',
  suspension: 'estruturas/suspensão.jpg',
}

/** URL da imagem técnica canônica da família (repo canônico, pasta estruturas). */
export function technicalImageUrl(family: ChassisComponentCostKey): string {
  return buildAssetUrl(SPECIFICATION_FAMILY_IMAGE_PATHS[family] ?? `estruturas/${family}.jpg`)
}

/** Rótulos canônicos pt-BR das famílias (mesma terminologia da Etapa B1). */
export const SPECIFICATION_FAMILY_LABELS: Record<ChassisComponentCostKey, string> = {
  ...INITIAL_STOCK_COMPONENT_LABELS,
}

export type RdVersionsStatus = 'loading' | 'ready' | 'empty' | 'error'

export interface RdVersionsState {
  status: RdVersionsStatus
  specs: ComponentSpecificationRecord[]
  errorMessage: string
}

export function formatCost(value: number): string {
  return `Cr$ ${value.toLocaleString('pt-BR')}`
}

/**
 * Rótulo legível de um atributo técnico. Usa os rótulos canônicos existentes
 * (rdConfig + famílias) e cai na própria chave quando não há rótulo mapeado.
 */
export function attributeLabel(key: string): string {
  const labels = RD_ATTRIBUTE_LABELS as Record<string, string> | undefined
  if (labels && typeof labels[key] === 'string') return labels[key]
  if (typeof SPECIFICATION_FAMILY_LABELS[key as ChassisComponentCostKey] === 'string') {
    return SPECIFICATION_FAMILY_LABELS[key as ChassisComponentCostKey]
  }
  return key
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
