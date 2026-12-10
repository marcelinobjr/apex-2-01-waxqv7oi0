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
