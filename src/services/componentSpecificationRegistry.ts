/**
 * src/services/componentSpecificationRegistry.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa D1 (MODELO CANÔNICO DE ESPECIFICAÇÕES TÉCNICAS).
 *
 * Camada PURA e reutilizável do registro lógico de especificações técnicas —
 * tipos + funções puras, sem I/O, sem PocketBase, sem interface e sem efeitos
 * colaterais. Prepara a integração futura com P&D (etapa D2) e fabricação
 * (etapa E), sem modificá-los nesta rodada.
 *
 * CONCEITO FUNDAMENTAL (três entidades de negócio distintas):
 * 1. Projeto de P&D   = investimento e desenvolvimento técnico (rd_projects).
 * 2. Especificação    = resultado REUTILIZÁVEL de um projeto concluído com
 *                       sucesso (esta camada — camada lógica, não persistida).
 * 3. Unidade física   = componente produzido a partir de uma especificação
 *                       (car_components, camada B2), cada uma com serial,
 *                       integridade, quilometragem e histórico próprios.
 *
 * O investimento em desenvolvimento NÃO se repete a cada fabricação: uma
 * especificação liberada pode originar N unidades físicas.
 *
 * Regras canônicas desta camada:
 * - Versionamento INDEPENDENTE por família (ex.: Asa Dianteira V1/V2/V3;
 *   Difusor V1/V2; Suspensão V1). V1 representa a especificação original
 *   comprovada de fábrica (Etapa B1).
 * - NÃO atribuir V1 automaticamente a componentes legados de origem
 *   desconhecida (preserva a regra B1/B2: origem desconhecida permanece assim).
 * - A versão pertence à ESPECIFICAÇÃO, não à unidade: fabricar não gera
 *   versão nova — gera nova unidade física da mesma especificação.
 * - IDEMPOTÊNCIA por projeto de origem: concluir/reprocessar o MESMO projeto
 *   NÃO duplica a especificação (mesma key canônica → mesma especificação).
 * - Projetos NÃO concluídos ou FRACASSADOS não geram especificação liberada.
 * - IMUTABILIDADE do resultado liberado: uma especificação liberada não tem
 *   seus resultados técnicos sobrescritos por projeto posterior (um projeto
 *   novo cria uma NOVA versão, nunca muta a anterior).
 * - Sem efeitos no motor esportivo, sem fabricação, sem débitos e sem
 *   migrações nesta rodada.
 */

import {
  CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS,
  type ChassisComponentCostKey,
} from '@/config/economyComponentCosts'
import { INITIAL_STOCK_COMPONENT_LABELS } from '@/services/initialComponentStockPolicy'
import type { RdStateCanonical } from '@/data/rdConfig'

/** Famílias não-PU com versionamento independente (as 8 das etapas B1/B2). */
export const SPECIFICATION_COMPONENT_TYPES: readonly ChassisComponentCostKey[] = [
  'floor',
  'diffuser',
  'brakes',
  'front_wing',
  'rear_wing',
  'gearbox',
  'sidepods',
  'suspension',
]

/**
 * Estados canônicos do P&D (rdConfig.ts) que AUTORIZAM liberação.
 * DESIGNED é o estado em que o resultado técnico foi materializado com
 * sucesso (pesquisa concluída sem fracasso); READY/INSTALLED já passaram
 * por fabricação a partir daquele resultado.
 */
export const SPECIFICATION_RELEASE_ALLOWED_STATES: readonly RdStateCanonical[] = [
  'DESIGNED',
  'MANUFACTURING',
  'READY',
  'INSTALLED',
]

/** Estado de liberação da especificação para fabricação. */
export type SpecificationReleaseState = 'LIBERADA' | 'AGUARDANDO_LIBERACAO' | 'NAO_LIBERADA'

export const SPECIFICATION_RELEASE_STATE_LABELS: Record<SpecificationReleaseState, string> = {
  LIBERADA: 'Liberada para fabricação',
  AGUARDANDO_LIBERACAO: 'Aguardando liberação',
  NAO_LIBERADA: 'Não liberada',
}

/**
 * Resultado técnico efetivamente obtido — PRESERVA os campos e a semântica
 * já existentes no P&D (result_detail de rd_projects), sem converter unidades:
 * - gainPct é o GANHO PERCENTUAL sorteado (mesma unidade do rd_pipeline).
 * - appliedGains são PONTOS de atributo (from -> to), quando já aplicados.
 * Esta rodada apenas REGISTRA os valores; nenhum efeito é aplicado ao carro.
 */
export interface SpecificationTechnicalResult {
  /** Resultado do sorteio técnico (EXCELLENT/NORMAL/POOR) — nunca FAILED aqui. */
  outcome: 'EXCELLENT' | 'NORMAL' | 'POOR'
  /** Ganho percentual canônico do P&D (mesma unidade, sem conversão). */
  gainPct: number
  /** Atributos-alvo do projeto (chaves canônicas de rdConfig). */
  targetAttributes: string[]
  /** Pontos de atributo efetivamente aplicados (from -> to), quando existentes. */
  appliedGains?: Record<string, { from: number; to: number }>
  /** Estratégia de risco do projeto de origem. */
  riskStrategy?: string
  /** Outros campos de result_detail preservados como está (sem reinterpretar). */
  raw?: Record<string, unknown>
}

/** Entrada mínima do registro do projeto de P&D de origem (espelha rd_projects). */
export interface SpecificationOriginProjectInput {
  id: string
  career_id: string
  /** status_canonical do projeto (RdStateCanonical). */
  status_canonical: RdStateCanonical | string
  /** Atributos-alvo: string JSON ou array — aceitos como vêm do registro. */
  target_attributes: string | string[]
  result_detail: Partial<{
    outcome?: string
    gainPct?: number
    targets?: string[]
    strategy?: string
    appliedGains?: Record<string, { from: number; to: number }>
  }> &
    Record<string, unknown>
}

/**
 * Registro lógico canônico de UMA especificação técnica reutilizável.
 * Não é persistência: é o contrato que a futura coleção/campo de vínculo
 * deverá espelhar (ver estratégia no relatório da D1).
 */
export interface ComponentSpecification {
  /** Identificador único da especificação (key canônica, ver buildSpecificationId). */
  id: string
  careerId: string
  teamId: string
  /** Temporada de origem da especificação. */
  seasonYear: number
  /** Família do componente (uma das 8 não-PU). */
  componentType: ChassisComponentCostKey
  /** Número da versão (1 = V1, especificação original de fábrica). */
  versionNumber: number
  /** Rótulo canônico da versão (V1, V2, V3...). */
  versionLabel: string
  /** Nome canônico pt-BR da família (terminologia APEX). */
  componentLabel: string
  /** Projeto de P&D de origem, quando a especificação nasce de pesquisa. */
  originProjectId?: string
  /** Especificação predecessora (de onde esta versão derivou), quando aplicável. */
  predecessorSpecificationId?: string
  /** Resultado técnico efetivamente obtido (imutável após a liberação). */
  technicalResult: SpecificationTechnicalResult
  /** Estado de liberação para fabricação. */
  releaseState: SpecificationReleaseState
  /** Custo unitário NOMINAL de fabricação (custo canônico da família). */
  unitFabricationCost: number
  /** Histórico de origem (eventos, em ordem). */
  originHistory: SpecificationOriginEvent[]
}

/** Evento do histórico de origem da especificação. */
export interface SpecificationOriginEvent {
  at: string
  kind: 'PROJECT_COMPLETED' | 'VERSION_DERIVED' | 'RELEASE_GRANTED'
  description: string
  originProjectId?: string
}

/** Erro canônico da camada (mensagens pt-BR, terminologia APEX). */
export class ComponentSpecificationError extends Error {}

/** Identificador canônico de família + versão (ex.: 'front_wing#V2'). */
export function buildSpecificationFamilyVersionKey(params: {
  componentType: ChassisComponentCostKey
  versionNumber: number
}): string {
  return `${params.componentType}#V${params.versionNumber}`
}

/**
 * Identificador ÚNICO da especificação: escopo (carreira/equipe/temporada) +
 * família + versão. Duas especificações nunca dividem o mesmo id; o MESMO
 * projeto de origem sempre resolve ao MESMO id (idempotência).
 */
export function buildSpecificationId(params: {
  careerId: string
  teamId: string
  seasonYear: number
  componentType: ChassisComponentCostKey
  versionNumber: number
}): string {
  if (!params.careerId || !params.teamId) {
    throw new ComponentSpecificationError(
      'Escopo inválido: carreira e equipe são obrigatórios para a especificação técnica.',
    )
  }
  const shortCareer = params.careerId.substring(0, 8)
  const shortTeam = params.teamId.substring(0, 6).toUpperCase()
  return `SPEC-${shortCareer}-${params.seasonYear}-${shortTeam}-${params.componentType.toUpperCase()}-V${params.versionNumber}`
}

/** Rótulo canônico da versão (V1, V2...). */
export function buildVersionLabel(versionNumber: number): string {
  if (!Number.isInteger(versionNumber) || versionNumber < 1) {
    throw new ComponentSpecificationError('Número de versão inválido: deve ser inteiro ≥ 1.')
  }
  return `V${versionNumber}`
}

/**
 * Liberação permitida? Projetos NÃO concluídos ou FRACASSADOS (FAILED,
 * CANCELLED, estados pré-conclusão) NUNCA liberam especificação.
 */
export function isSpecificationReleaseAllowed(
  projectStatusCanonical: RdStateCanonical | string,
): boolean {
  return (SPECIFICATION_RELEASE_ALLOWED_STATES as readonly string[]).includes(
    projectStatusCanonical,
  )
}

/** Normaliza target_attributes (string JSON ou array) para array de chaves. */
function normalizeTargetAttributes(raw: string | string[]): string[] {
  if (Array.isArray(raw)) return raw.filter((a): a is string => typeof a === 'string')
  if (typeof raw !== 'string' || raw.trim() === '') return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed.filter((a): a is string => typeof a === 'string')
    return []
  } catch {
    return []
  }
}

/**
 * Extrai o resultado técnico do projeto de origem SEM alterar fórmulas nem
 * converter unidades: gainPct segue como ganho percentual do P&D e
 * appliedGains como pontos de atributo, exatamente como em rd_projects.
 */
export function extractSpecificationTechnicalResult(
  origin: SpecificationOriginProjectInput,
): SpecificationTechnicalResult {
  const detail = origin.result_detail ?? {}
  const outcome = detail.outcome
  if (outcome !== 'EXCELLENT' && outcome !== 'NORMAL' && outcome !== 'POOR') {
    throw new ComponentSpecificationError(
      'Projeto sem resultado técnico válido para gerar especificação (somente conclusão bem-sucedida: EXCELLENT, NORMAL ou POOR).',
    )
  }
  const targetsFromDetail = Array.isArray(detail.targets) ? detail.targets : []
  const targetAttributes = targetsFromDetail.length
    ? targetsFromDetail
    : normalizeTargetAttributes(origin.target_attributes)
  return {
    outcome,
    gainPct: Number(detail.gainPct || 0),
    targetAttributes,
    appliedGains: detail.appliedGains,
    riskStrategy: typeof detail.strategy === 'string' ? detail.strategy : undefined,
    raw: { ...detail },
  }
}

/** Próximo número de versão a partir das especificações JÁ existentes da família. */
export function nextVersionNumberForFamily(
  existing: Pick<ComponentSpecification, 'componentType' | 'versionNumber'>[],
  componentType: ChassisComponentCostKey,
): number {
  return (
    existing
      .filter((s) => s.componentType === componentType)
      .reduce((max, s) => Math.max(max, s.versionNumber), 0) + 1
  )
}

/** Um projeto de origem já gerou especificação? (base da idempotência). */
export function findSpecificationByOriginProject<
  T extends Pick<ComponentSpecification, 'originProjectId'>,
>(existing: T[], originProjectId: string): T | undefined {
  return existing.find((s) => s.originProjectId === originProjectId)
}

/** Uma especificação liberada é IMUTÁVEL no resultado técnico. */
export function isReleasedSpecification(
  spec: Pick<ComponentSpecification, 'releaseState'>,
): boolean {
  return spec.releaseState === 'LIBERADA'
}

/** Plano de criação/atualização do registro lógico (o consumidor persiste). */
export interface SpecificationRegistryPlan {
  /** Especificação a CRIAR (quando o projeto ainda não gerou especificação). */
  create?: ComponentSpecification
  /** Especificação já existente para o projeto (idempotência: nada a fazer). */
  existing?: ComponentSpecification
  /** True quando o plano é NO-OP (projeto já processado ou inelegível). */
  noop: boolean
  /** Motivo canônico do no-op (pt-BR). */
  noopReason?: string
}

/**
 * Planeja a especificação gerada pela CONCLUSÃO de um projeto de P&D —
 * função pura de idempotência + liberação + imutabilidade:
 * - Projeto fracassado/não concluído → no-op NAO_LIBERADA (nunca especificação).
 * - Projeto já processado → no-op idempotente (retorna a existente, sem duplicar).
 * - Liberação nova → especificação com estado LIBERADA e resultado IMUTÁVEL.
 */
export function planSpecificationFromProject(params: {
  origin: SpecificationOriginProjectInput
  careerId: string
  teamId: string
  seasonYear: number
  componentType: ChassisComponentCostKey
  /** Especificações já existentes no escopo (carreira/equipe). */
  existingSpecifications: ComponentSpecification[]
  timestamp?: string
}): SpecificationRegistryPlan {
  const { origin, componentType, existingSpecifications } = params
  const timestamp = params.timestamp ?? new Date().toISOString()

  // Idempotência PRIMEIRO: reprocessar a conclusão do mesmo projeto não duplica.
  const existing = findSpecificationByOriginProject(existingSpecifications, origin.id)
  if (existing) {
    return {
      noop: true,
      existing,
      noopReason: 'Projeto de origem já possui especificação registrada — nada é duplicado.',
    }
  }

  // Fracasso / não conclusão: NUNCA libera especificação.
  if (!isSpecificationReleaseAllowed(origin.status_canonical)) {
    return {
      noop: true,
      noopReason:
        'Projeto não concluído com sucesso (estado ' +
        String(origin.status_canonical) +
        ') — não gera especificação liberada para fabricação.',
    }
  }

  // Versão: independente por família; nunca inferior a 2 para origem em P&D
  // (V1 é a especificação original comprovada de fábrica, Etapa B1 — um projeto
  // de P&D cria a PRÓXIMA versão da família, não sobrescreve a existente).
  const existingOfFamily = existingSpecifications.filter(
    (s) =>
      s.careerId === params.careerId &&
      s.teamId === params.teamId &&
      s.componentType === componentType,
  )
  const versionNumber = nextVersionNumberForFamily(existingOfFamily, componentType)
  const predecessor =
    existingOfFamily.length > 0
      ? existingOfFamily.reduce((latest, s) =>
          s.versionNumber > latest.versionNumber ? s : latest,
        )
      : undefined

  const technicalResult = extractSpecificationTechnicalResult(origin)
  const releaseState: SpecificationReleaseState = 'LIBERADA'
  const id = buildSpecificationId({
    careerId: params.careerId,
    teamId: params.teamId,
    seasonYear: params.seasonYear,
    componentType,
    versionNumber,
  })

  const spec: ComponentSpecification = {
    id,
    careerId: params.careerId,
    teamId: params.teamId,
    seasonYear: params.seasonYear,
    componentType,
    versionNumber,
    versionLabel: buildVersionLabel(versionNumber),
    componentLabel: INITIAL_STOCK_COMPONENT_LABELS[componentType],
    originProjectId: origin.id,
    predecessorSpecificationId: predecessor?.id,
    technicalResult,
    releaseState,
    unitFabricationCost: CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[componentType],
    originHistory: [
      {
        at: timestamp,
        kind: 'PROJECT_COMPLETED',
        description:
          'Especificação ' +
          spec_label(INITIAL_STOCK_COMPONENT_LABELS[componentType], versionNumber) +
          ' originada do projeto de P&D concluído com sucesso.',
        originProjectId: origin.id,
      },
      {
        at: timestamp,
        kind: 'RELEASE_GRANTED',
        description: 'Liberação para fabricação concedida na conclusão do projeto.',
        originProjectId: origin.id,
      },
    ],
  }

  return { create: spec, noop: false }
}

function spec_label(componentLabel: string, versionNumber: number): string {
  return `${componentLabel} ${buildVersionLabel(versionNumber)}`
}
void spec_label

/**
 * Plano de fabricação a partir de uma especificação — PREPARAÇÃO da etapa E:
 * versão pertence à especificação; a fabricação gera UNIDADES novas da MESMA
 * versão (nunca versão nova). Sem fabricação efetiva nesta rodada.
 */
export interface FabricationFromSpecificationPlan {
  specificationId: string
  componentType: ChassisComponentCostKey
  versionLabel: string
  /** Número de unidades planejadas (a fabricação efetiva é da etapa E). */
  unitCount: number
  /** Serial base determinístico por especificação (sufixo por unidade na etapa E). */
  unitSerialPrefix: string
  /** Custo unitário nominal (canônico, sem débito nesta rodada). */
  unitFabricationCost: number
}

export function planFabricationUnitsFromSpecification(params: {
  specification: ComponentSpecification
  unitCount: number
}): FabricationFromSpecificationPlan {
  const { specification } = params
  if (!isReleasedSpecification(specification)) {
    throw new ComponentSpecificationError(
      'Fabricação bloqueada: a especificação não está liberada para fabricação.',
    )
  }
  if (!Number.isInteger(params.unitCount) || params.unitCount < 1) {
    throw new ComponentSpecificationError(
      'Quantidade inválida: a fabricação planeja ao menos uma unidade física.',
    )
  }
  return {
    specificationId: specification.id,
    componentType: specification.componentType,
    versionLabel: specification.versionLabel,
    unitCount: params.unitCount,
    unitSerialPrefix: `${specification.id}-U`,
    unitFabricationCost: specification.unitFabricationCost,
  }
}

/** Unidade física vinculada a uma especificação (preparação do vínculo futuro). */
export interface PhysicalUnitSpecificationLink {
  /** Identificador da unidade física (car_components). */
  unitId: string
  /** Serial físico da unidade. */
  physicalSerial: string
  /** Especificação de origem da unidade (quando conhecida — legados ficam de fora). */
  specificationId?: string
  /** Rótulo da versão quando a unidade tem especificação conhecida. */
  versionLabel?: string
}

/**
 * Lê o vínculo unidade↔especificação de registros existentes SEM INFERIR:
 * unidades legadas (sem spec_level) permanecem SEM especificação — nunca
 * recebem V1 automático (preserva a regra B1/B2). O campo spec_level do
 * registro é a única fonte do vínculo nesta rodada.
 */
export function readUnitSpecificationLink(params: {
  unit: { id?: string; physical_serial?: string; spec_level?: string; component_type?: string }
  specifications: Pick<ComponentSpecification, 'id' | 'versionLabel' | 'componentType'>[]
}): PhysicalUnitSpecificationLink {
  const specLevel = params.unit.spec_level
  if (!specLevel) {
    return {
      unitId: params.unit.id ?? '',
      physicalSerial: params.unit.physical_serial ?? '',
    }
  }
  // Vínculo somente quando existe especificação registrada com a mesma família+versão.
  const componentType = params.unit.component_type as ChassisComponentCostKey | undefined
  const match = params.specifications.find(
    (s) =>
      componentType !== undefined &&
      s.componentType === componentType &&
      s.versionLabel === specLevel,
  )
  if (!match) {
    return {
      unitId: params.unit.id ?? '',
      physicalSerial: params.unit.physical_serial ?? '',
    }
  }
  return {
    unitId: params.unit.id ?? '',
    physicalSerial: params.unit.physical_serial ?? '',
    specificationId: match.id,
    versionLabel: match.versionLabel,
  }
}

/**
 * ESTRATÉGIA DE PERSISTÊNCIA FUTURA (preparação — nada executado nesta rodada):
 * A especificação lógica desta camada deverá ser espelhada em uma NOVA coleção
 * `component_specifications` (key canônica buildSpecificationId como unique),
 * com campos: career_id, team_id, season_year, component_type, version_number,
 * origin_project_id (vínculo com rd_projects), predecessor_specification_id,
 * technical_result (JSON = result_detail do projeto, imutável após liberação),
 * release_state, unit_fabrication_cost e origin_history. As unidades físicas
 * (car_components) passam a referenciar a especificação pelo campo EXISTENTE
 * spec_level (família+versão) — sem reconstruir históricos por inferência.
 * A etapa D2 decide a migração; esta rodada NÃO executa nenhuma.
 */
