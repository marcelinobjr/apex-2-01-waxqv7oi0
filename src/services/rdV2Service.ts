// src/services/rdV2Service.ts
// APEX 2.01 — RD-UI: cliente do módulo P&D V2.
//
// REGRA CENTRAL DESTE ARQUIVO: ele NÃO calcula nada de economia.
// Custo, prazo, probabilidade, potencial, capacidade e compatibilidade vêm
// SEMPRE do servidor. O frontend apenas apresenta. Se uma rota falhar, o
// componente mostra erro e mantém a informação indisponível — nunca inventa
// valor, nunca cai para uma constante local.

import pb from '../lib/pocketbase/client'

export type RdPhilosophy = 'CONTINUIDADE' | 'EVOLUCAO' | 'REFORMULACAO' | 'REVOLUCAO'

export interface RdV2Regulation {
  escopo: string
  codigo: string
  ano: number
  natureza: 'ESTABILIDADE' | 'REVISAO_PARCIAL' | 'GRANDE_MUDANCA'
  areas_afetadas: string[]
  inicio_vigencia: number
  fim_vigencia: number
  anuncio: number
  exige_conceito_novo: boolean
}

export interface RdV2PhilosophyOption {
  id: RdPhilosophy
  label: string
  investimento: number
  prazo_ajustado: number
  envelope_min: number
  envelope_max: number
  potencial_medio: number
  risco_conceito: number
  disponivel: boolean
  motivo_indisponivel: string | null
  compativel_regulamento: boolean
}

export interface RdV2AnnualStatus {
  success: boolean
  career_id: string
  season_current: number
  season_target: number
  total_gps: number
  gps_official_closed: number
  unlocked_after_gp: number
  unlocked: boolean
  regulations: {
    CHASSI: { vigente: RdV2Regulation | null; alvo: RdV2Regulation | null; anunciado: boolean }
    PU: { vigente: RdV2Regulation | null; alvo: RdV2Regulation | null; anunciado: boolean }
  }
  philosophies: RdV2PhilosophyOption[]
  active_project: RdV2AnnualProject | null
  projects_history: RdV2AnnualProject[]
  gates: { cycles: boolean; annual: boolean }
  finance: { cash_free: number; cap_free: number }
}

export interface RdV2AnnualProject {
  id: string
  philosophy: RdPhilosophy
  origin_season: number
  target_season: number
  regulation_code: string
  state: 'OPEN' | 'RUNNING' | 'FROZEN' | 'ABANDONED'
  authorized_investment: number
  consumed_investment: number
  reserved_investment: number
  duration_gps: number
  gps_processed: number
  progress_pct: number
  frozen_at: string | null
  area_progress: { id: string; label: string; pct: number }[]
  reports: { at: string; text: string; precision: number }[]
  concept_result: {
    erroConceito?: boolean
    evento?: string | null
    deltas?: Record<string, number>
  } | null
  forecast_freeze_gp: number
}

export interface RdV2Facilities {
  success: boolean
  capability_total: number
  capability_committed: number
  capability_free: number
  industrial_breakdown: { factory_level: number; structure_level: number; base: number }
  research: { code: string; label: string; level: number; committed: number; eligible: boolean }[]
}

export interface RdV2FabricationOrder {
  id: string
  kind: 'FABRICACAO' | 'REVISAO'
  specification_id: string
  component_label: string
  priority: number
  points_required: number
  points_processed: number
  quantity_authorized: number
  quantity_delivered: number
  investment: number
  state: string
  forecast_gps: number
}

export interface RdV2Fabrication {
  success: boolean
  capability_total: number
  capability_committed: number
  capability_free: number
  orders: RdV2FabricationOrder[]
  can_authorize: boolean
  blocked_reason: string | null
  data_warning: string | null
}

// ---- Projetos e Versões V2 ----

export interface RdV2Family {
  id: string
  label: string
  attributes: string[]
}

export interface RdV2Tier {
  id: 'T1' | 'T2' | 'T3'
  cost: number
  rounds: number
  risk?: string
}

export interface RdV2Strategy {
  id: 'CONSERVADORA' | 'EQUILIBRADA' | 'AGRESSIVA'
  label: string
  note: string
}

export interface RdV2Catalog {
  success: boolean
  families: RdV2Family[]
  tiers: RdV2Tier[]
  strategies: RdV2Strategy[]
  authoritative: string
}

export interface RdV2Project {
  id: string
  name: string
  category: string
  engine: string
  state: string
  status: string
  active: boolean
  target_attributes: string[]
  target_component: string | null
  risk_strategy: string | null
  tier: string | null
  cost: number
  spent: number
  reserved: number
  released: number
  duration_rounds: number
  rounds_remaining: number
  progress_pct: number
  facility_allocations: Record<string, unknown>
  technical_result: Record<string, unknown> | null
  can_cancel: boolean
  cancel_blocked_reason: string | null
}

export interface RdV2ProjectsResponse {
  success: boolean
  career_id: string
  projects: RdV2Project[]
}

export interface RdV2Specification {
  id: string
  specification_id: string
  family: string
  family_label: string
  version_number: number
  version_label: string
  predecessor_specification_id: string | null
  origin_project_id: string | null
  season_year: number
  target_attributes: string[]
  deltas: Record<string, number>
  accumulated: number
  release_state: string
  unit_fabrication_cost: number
  technical_result_text: string | null
  available_for_fabrication: boolean
}

export interface RdV2SpecificationsResponse {
  success: boolean
  career_id: string
  total: number
  specifications: RdV2Specification[]
  by_family: Record<string, RdV2Specification[]>
  note: string
}

export interface RdV2ProposalInput {
  career_id: string
  family: string
  attributes: string[]
  predecessor_specification_id?: string | null
  tier: string
  risk_strategy: string
}

export interface RdV2Preview {
  success: boolean
  tier: string
  strategy: string
  family: string
  attributes: string[]
  cost: number
  rounds: number
  facility_level_effective: number
  facility_count: number
  quality_factor: number
  distribution: Record<string, number>
  expected_points: number
  cash_free: number
  cap_free: number
  affordable: boolean
  note: string
}

async function call<T>(method: 'GET' | 'POST', path: string, payload?: unknown): Promise<T> {
  const token = pb.authStore.token
  const baseUrl = pb.baseUrl.replace(/\/$/, '')
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: token } : {}),
    },
    body: method === 'POST' ? JSON.stringify(payload || {}) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const message = (data as { message?: string }).message || `Erro ${res.status} em ${path}`
    throw new Error(message)
  }
  return data as T
}

export const rdV2Service = {
  /** Regulamento vigente/alvo e estado do programa anual da carreira. */
  annualStatus(careerId: string): Promise<RdV2AnnualStatus> {
    return call('GET', `/backend/v1/rd/v2/annual/status?career_id=${encodeURIComponent(careerId)}`)
  },

  /** Capacidade de pesquisa e instalações elegíveis (nada é calculado aqui). */
  facilities(careerId: string): Promise<RdV2Facilities> {
    return call('GET', `/backend/v1/rd/v2/facilities?career_id=${encodeURIComponent(careerId)}`)
  },

  /** Ordens industriais da carreira, com capacidade e bloqueio vindos do servidor. */
  fabrication(careerId: string): Promise<RdV2Fabrication> {
    return call('GET', `/backend/v1/rd/v2/fabrication?career_id=${encodeURIComponent(careerId)}`)
  },

  /** Contrata a filosofia anual. O servidor valida tudo; aqui só se envia a escolha. */
  startAnnual(
    careerId: string,
    philosophy: RdPhilosophy,
  ): Promise<{ ok: boolean; project_id: string; idempotent?: boolean }> {
    return call('POST', '/backend/v1/rd/v2/annual/start', {
      career_id: careerId,
      philosophy,
    })
  },

  /** Abandona o projeto anual antes do congelamento (perde o consumido). */
  abandonAnnual(
    careerId: string,
    projectId: string,
    reason: string,
  ): Promise<{ ok: boolean; refunded: number }> {
    return call('POST', '/backend/v1/rd/v2/annual/abandon', {
      career_id: careerId,
      project_id: projectId,
      reason,
    })
  },

  /** Oito famílias físicas, tiers e estratégias — vem do servidor. */
  catalog(): Promise<RdV2Catalog> {
    return call('GET', '/backend/v1/rd/v2/catalog')
  },

  /** Projetos V2 reais da carreira, com estado e resultado tecnológico. */
  projects(careerId: string): Promise<RdV2ProjectsResponse> {
    return call('GET', `/backend/v1/rd/v2/projects?career_id=${encodeURIComponent(careerId)}`)
  },

  /** Catálogo de versões técnicas por família. */
  specifications(careerId: string): Promise<RdV2SpecificationsResponse> {
    return call('GET', `/backend/v1/rd/v2/specifications?career_id=${encodeURIComponent(careerId)}`)
  },

  /** Resumo antes de contratar. NÃO grava nada. */
  previewProject(payload: RdV2ProposalInput): Promise<RdV2Preview> {
    return call('POST', '/backend/v1/rd/v2/preview-project', payload)
  },

  /** Contrata o projeto. O servidor recusa qualquer campo fora da allowlist. */
  proposeProject(
    payload: RdV2ProposalInput & { name?: string },
  ): Promise<{ ok: boolean; project: { id: string } }> {
    return call('POST', '/backend/v1/rd/v2/propose-project', payload)
  },

  /**
   * Cancela um projeto V2 em RESERVED ou RESEARCHING e devolve a reserva do que
   * não foi consumido (RD-V2-CANCEL-01, 27/12/2026).
   *
   * Existia `proposeProject` sem irmã: contratar reservava caixa e teto para
   * sempre, sem nenhuma via de desfazer. O servidor recusa projeto em DESIGNED
   * (pesquisa concluída tem resultado técnico e não é reversível) e recusa
   * projeto do motor legado — esse continua no `/rd/cancel`.
   */
  cancelProject(
    careerId: string,
    projectId: string,
    reason?: string,
  ): Promise<{
    ok: boolean
    project_id: string
    status: string
    refunded_cash: number
    consumed_not_refunded: number
    alreadyCancelled?: boolean
  }> {
    return call('POST', '/backend/v1/rd/v2/cancel-project', {
      career_id: careerId,
      project_id: projectId,
      ...(reason ? { reason } : {}),
    })
  },

  /**
   * Libera ou arquiva uma especificação. NÃO fabrica, NÃO instala e NÃO dá
   * ganho esportivo imediato — só muda o ciclo de vida.
   */
  releaseSpecification(
    careerId: string,
    specificationId: string,
    action: 'RELEASE' | 'ARCHIVE',
    reason?: string,
  ): Promise<{ ok: boolean; release_state: string; idempotent?: boolean }> {
    return call('POST', '/backend/v1/rd/v2/spec-release', {
      career_id: careerId,
      specification_id: specificationId,
      action,
      ...(reason ? { reason } : {}),
    })
  },

  /** Configuração tecnológica efetiva de cada cockpit (fonte do motor esportivo). */
  cockpitConfig(careerId: string): Promise<{
    contribution: Record<string, Record<string, number>>
    installed: Record<string, unknown[]>
    inconsistencies: unknown[]
  }> {
    return call('GET', `/backend/v1/rd/v2/cockpit-config?career_id=${encodeURIComponent(careerId)}`)
  },
}

export const RD_V2_ATTRIBUTE_LABELS: Record<string, string> = {
  aeroDownforce: 'Carga aerodinâmica',
  aeroEfficiency: 'Eficiência aerodinâmica',
  mechanicalGrip: 'Aderência mecânica',
  chassisBalance: 'Equilíbrio do chassi',
  brakingPerformance: 'Frenagem',
  tyrePreservation: 'Preservação dos pneus',
  thermalManagement: 'Gestão térmica',
  chassisReliability: 'Confiabilidade do chassi',
}
