/**
 * src/services/componentSpecificationPersistence.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa D2-A: PERSISTÊNCIA CANÔNICA DAS
 * ESPECIFICAÇÕES TÉCNICAS (infraestrutura — nada de interface nesta rodada).
 *
 * Camada compacta e reutilizável sobre a coleção canônica
 * `component_specifications` (migração 0125), espelhando o contrato da D1
 * (src/services/componentSpecificationRegistry.ts — não cria um segundo
 * registro lógico).
 *
 * Regras desta rodada:
 * - A coleção tem create/update/delete NULOS no cliente: a criação acontece
 *   SOMENTE pela rota autorizada do backend
 *   (POST /backend/v1/engineering/specifications/register), que aplica o
 *   plano canônico da D1 de forma idempotente (por projeto de origem) e conta
 *   com os índices únicos parciais do banco como última linha de defesa
 *   (requisições concorrentes, reprocessamento e recuperação após falhas).
 * - Consultas: o dono da carreira vê só as especificações da própria carreira
 *   (regras de API da coleção — user_id = @request.auth.id).
 * - NENHUMA alteração de ganhos técnicos, versões, custos, projetos de
 *   origem ou estado de liberação é possível pelo cliente (a camada NÃO
 *   expõe update nem delete — histórico append-only).
 *
 * O cliente PocketBase é importado DINAMICAMENTE (export default) para que a
 * suíte isolada desta camada compile em CommonJS sem tocar o ambiente real;
 * em produção o módulo padrão de src/lib/pocketbase/client é sempre usado.
 */

import { type ChassisComponentCostKey } from '@/config/economyComponentCosts'
import {
  type ComponentSpecification,
  type SpecificationRegistryPlan,
  type SpecificationReleaseState,
  type SpecificationOriginEvent,
  ComponentSpecificationError,
} from '@/services/componentSpecificationRegistry'

/** Nome canônico da coleção (migração 0125). */
export const SPECIFICATIONS_COLLECTION = 'component_specifications'

/** Rota autorizada do servidor para registro idempotente de especificações. */
export const SPECIFICATIONS_REGISTER_ROUTE = '/backend/v1/engineering/specifications/register'

/** Índice único parcial: um mesmo projeto de P&D nunca origina duas especificações. */
export const SPEC_ORIGIN_PROJECT_UNIQUE_INDEX = 'idx_spec_origin_project'
/** Índice único parcial de versão: (carreira, equipe, temporada, família, versão). */
export const SPEC_VERSION_UNIQUE_INDEX = 'idx_spec_version_unique'
/** Condição nula dos índices parciais: especificações de fábrica ficam de fora. */
export const SPEC_PARTIAL_INDEX_CONDITION = "origin_project_id != ''"

/** Registro bruto da coleção component_specifications (snake_case do banco). */
export interface ComponentSpecificationRecord {
  id: string
  career_id: string
  user_id: string
  team_id: string
  season_year: number
  specification_id: string
  component_type: string
  component_label: string
  version_number: number
  version_label: string
  origin_project_id: string
  predecessor_specification_id: string
  target_attributes: string[] | string | null
  technical_result: Record<string, unknown> | null
  release_state: SpecificationReleaseState
  unit_fabrication_cost: number
  origin_history: SpecificationOriginEvent[] | null
  created: string
  updated: string
  expand?: Record<string, unknown>
}

/** Superfície mínima do cliente PocketBase usada por esta camada (para injeção em suítes). */
export interface SpecificationPbClient {
  collection: (name: string) => {
    getFullList: (opts?: Record<string, unknown>) => Promise<unknown[]>
    getList: (page: number, perPage: number, opts?: Record<string, unknown>) => Promise<unknown>
    getOne: (id: string, opts?: Record<string, unknown>) => Promise<unknown>
  }
  send: (path: string, opts?: Record<string, unknown>) => Promise<unknown>
}

let pbOverride: SpecificationPbClient | null = null

/** Apenas para suítes isoladas (padrão B1/B2/D1): injeta um cliente falso, sem I/O real. */
export function __setPbClientForTests(client: SpecificationPbClient | null): void {
  pbOverride = client
}

async function getClient(): Promise<SpecificationPbClient> {
  if (pbOverride) return pbOverride
  const mod = await import('@/lib/pocketbase/client')
  return mod.default as unknown as SpecificationPbClient
}

/** Traduz erros do PocketBase para pt-BR com terminologia APEX (nunca erro cru). */
export function translateSpecificationPersistenceError(err: unknown): string {
  if (err instanceof ComponentSpecificationError) return err.message
  const anyErr = err as { status?: number; message?: string; response?: { message?: string } }
  const status = anyErr?.status
  if (status === 404) {
    return 'Especificação técnica não encontrada nesta carreira.'
  }
  if (status === 403) {
    return 'Acesso negado: especificações técnicas de outras carreiras não podem ser consultadas.'
  }
  if (status === 400) {
    return 'Registro de especificação inválido: verifique carreira, equipe, temporada, família e projeto de P&D de origem.'
  }
  const raw = anyErr?.response?.message || anyErr?.message
  return raw
    ? 'Falha ao acessar especificações técnicas: ' + raw
    : 'Falha ao acessar especificações técnicas. Tente novamente.'
}

/**
 * Lista especificações por escopo (carreira; equipe/temporada/família opcionais).
 * O filtro de dono é aplicado NO SERVIDOR pelas regras de API da coleção
 * (user_id = @request.auth.id); aqui escopo e família refinam a consulta.
 */
export async function listSpecifications(params: {
  careerId: string
  teamId?: string
  seasonYear?: number
  componentType?: ChassisComponentCostKey
  sort?: string
}): Promise<ComponentSpecificationRecord[]> {
  const client = await getClient()
  const filters: string[] = [`career_id = "${escapeFilter(params.careerId)}"`]
  if (params.teamId) filters.push(`team_id = "${escapeFilter(params.teamId)}"`)
  if (typeof params.seasonYear === 'number') {
    filters.push(`season_year = ${params.seasonYear}`)
  }
  if (params.componentType) {
    filters.push(`component_type = "${escapeFilter(params.componentType)}"`)
  }
  try {
    return (await client.collection(SPECIFICATIONS_COLLECTION).getFullList({
      filter: filters.join(' && '),
      sort: params.sort ?? '-created',
    })) as ComponentSpecificationRecord[]
  } catch (err) {
    throw new ComponentSpecificationError(translateSpecificationPersistenceError(err))
  }
}

/** Consulta pelo identificador canônico da D1 (buildSpecificationId). */
export async function getSpecificationByCanonicalId(params: {
  careerId: string
  specificationId: string
}): Promise<ComponentSpecificationRecord | null> {
  const client = await getClient()
  try {
    const rows = (await client.collection(SPECIFICATIONS_COLLECTION).getList(1, 1, {
      filter: `career_id = "${escapeFilter(params.careerId)}" && specification_id = "${escapeFilter(params.specificationId)}"`,
    })) as { items: ComponentSpecificationRecord[] }
    return rows.items[0] ?? null
  } catch (err) {
    throw new ComponentSpecificationError(translateSpecificationPersistenceError(err))
  }
}

/**
 * Consulta a especificação originada por determinado projeto de P&D.
 * Base da idempotência por projeto — espelha findSpecificationByOriginProject da D1.
 */
export async function getSpecificationByOriginProject(
  originProjectId: string,
): Promise<ComponentSpecificationRecord | null> {
  const client = await getClient()
  try {
    const rows = (await client.collection(SPECIFICATIONS_COLLECTION).getList(1, 1, {
      filter: `origin_project_id = "${escapeFilter(originProjectId)}"`,
    })) as { items: ComponentSpecificationRecord[] }
    return rows.items[0] ?? null
  } catch (err) {
    throw new ComponentSpecificationError(translateSpecificationPersistenceError(err))
  }
}

/** Consulta pelo id do registro (o dono é garantido pela regra de API da coleção). */
export async function getSpecificationById(
  recordId: string,
): Promise<ComponentSpecificationRecord | null> {
  const client = await getClient()
  try {
    return (await client
      .collection(SPECIFICATIONS_COLLECTION)
      .getOne(recordId)) as ComponentSpecificationRecord
  } catch (err) {
    const anyErr = err as { status?: number }
    if (anyErr?.status === 404) return null
    throw new ComponentSpecificationError(translateSpecificationPersistenceError(err))
  }
}

export interface RegisterSpecificationServerResult {
  ok: boolean
  idempotent: boolean
  noopReason?: string
  specification?: {
    id: string
    specificationId: string
    versionLabel: string
    releaseState: SpecificationReleaseState
  }
}

/**
 * Registra uma especificação de forma IDEMPOTENTE via rota autorizada do
 * SERVIDOR (nunca pela API pública da coleção — createRule é nulo).
 * A validação canônica da D1 acontece no servidor (idempotência por projeto,
 * liberação permitida, resultado técnico) e o banco garante unicidade pelos
 * índices únicos parciais mesmo sob requisições concorrentes.
 */
export async function registerSpecificationViaServer(params: {
  careerId: string
  teamId: string
  seasonYear: number
  componentType: ChassisComponentCostKey
  originProjectId: string
}): Promise<RegisterSpecificationServerResult> {
  const client = await getClient()
  try {
    return (await client.send(SPECIFICATIONS_REGISTER_ROUTE, {
      method: 'POST',
      body: {
        career_id: params.careerId,
        team_id: params.teamId,
        season_year: params.seasonYear,
        component_type: params.componentType,
        origin_project_id: params.originProjectId,
      },
    })) as RegisterSpecificationServerResult
  } catch (err) {
    throw new ComponentSpecificationError(translateSpecificationPersistenceError(err))
  }
}

/** Mapeia um registro do banco para o contrato canônico da D1 (somente leitura). */
export function toCanonicalSpecification(
  record: ComponentSpecificationRecord,
): ComponentSpecification {
  return {
    id: record.specification_id,
    careerId: record.career_id,
    teamId: record.team_id,
    seasonYear: record.season_year,
    componentType: record.component_type as ChassisComponentCostKey,
    versionNumber: record.version_number,
    versionLabel: record.version_label,
    componentLabel: record.component_label,
    originProjectId: record.origin_project_id || undefined,
    predecessorSpecificationId: record.predecessor_specification_id || undefined,
    technicalResult: (record.technical_result ??
      {}) as unknown as ComponentSpecification['technicalResult'],
    releaseState: record.release_state,
    unitFabricationCost: record.unit_fabrication_cost,
    originHistory: record.origin_history ?? [],
  }
}

function escapeFilter(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

// Reexportações do contrato da D1: o consumidor (D2-B) importa a persistência
// e o modelo canônico de um único ponto — sem duplicar o registro lógico.
export type {
  ComponentSpecification,
  SpecificationRegistryPlan,
  SpecificationReleaseState,
  SpecificationOriginEvent,
} from '@/services/componentSpecificationRegistry'
