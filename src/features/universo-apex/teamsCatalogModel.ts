// UX-UNI-01B.1 — Universo APEX / Catálogo de Equipes.
// Projeção pura do catálogo completo (fonte: catálogo canônico de equipes do
// jogo) cruzada com a participação da carreira ativa (mesma teams_config_frozen
// da R1.2, associada por ID estável — nunca por nome, pilotos, contratos ou
// pontos). Sem carreira ou com contexto indisponível, a participação fica
// UNKNOWN: nenhuma equipe vira "fora" com falsa certeza.
import type { Team } from '@/data/game'
import type { UniverseTeamRow } from './universeGridModel'
import { normalizeUniverseSearch } from './universeGridModel'

export type TeamParticipationStatus = 'in' | 'out' | 'unknown'
export type TeamsCatalogFilter = 'all' | 'in' | 'out'
export type TeamsCatalogContextStatus = 'no_career' | 'error' | 'loading' | 'ready'

export interface TeamsCatalogEntry {
  id: string
  nome: string
  codigo: string
  pais: string
  codigoPais: string
  corPrimaria: string
  corSecundaria: string
  /** Fonte do motor exibida no cartão: carreira (participante), cadastro ou nula. */
  engineLabel: string | null
  engineLabelSource: 'career' | 'registry' | null
  carImageUrl: string
  smallLogoUrl: string
  managedByUser: boolean
  participation: TeamParticipationStatus
  /** Row do Grid quando participante confirmado; null caso contrário. */
  universeRow: UniverseTeamRow | null
  team: Team
}

export interface TeamsCatalogInput {
  teams: readonly Team[]
  /** Participantes confirmados da carreira ativa (rows do Grid da R1.2). */
  universeRows: readonly UniverseTeamRow[]
  managedTeamId: string | null
}

const FALLBACK_TEAM_COLOR = '#64748b'

/**
 * Constrói o catálogo completo deduplicado por ID canônico + participação.
 * Regra E5: um snapshot incompleto nunca produz complemento "fora" —
 * equipes sem correspondência confirmada ficam 'unknown' quando o contexto
 * não é confiável, e 'out' apenas com lista de participantes válida.
 */
export function buildTeamsCatalog(input: TeamsCatalogInput): TeamsCatalogEntry[] {
  const byId = new Map<string, TeamsCatalogEntry>()
  for (const team of input.teams) {
    if (!team?.id || byId.has(team.id)) continue
    byId.set(team.id, {
      id: team.id,
      nome: team.nome,
      codigo: team.codigo,
      pais: team.pais,
      codigoPais: team.codigoPais,
      corPrimaria: team.corPrimaria || FALLBACK_TEAM_COLOR,
      corSecundaria: team.corSecundaria || FALLBACK_TEAM_COLOR,
      engineLabel: null,
      engineLabelSource: null,
      carImageUrl: '',
      smallLogoUrl: '',
      managedByUser: input.managedTeamId === team.id,
      participation: 'unknown',
      universeRow: null,
      team,
    })
  }

  // Participação só é confirmada pelo snapshot; inconsistência (ID sem
  // correspondência no catálogo) é sinalizada, não inflada em ficha nova.
  for (const row of input.universeRows) {
    const entry = byId.get(row.id)
    if (!entry) continue
    entry.participation = 'in'
    entry.universeRow = row
    entry.engineLabel = row.engineSupplier || null
    entry.engineLabelSource = row.engineId ? 'career' : null
  }
  return [...byId.values()]
}

/**
 * Marca o complemento "fora" APENAS quando a lista de participantes é
 * considerada íntegra (nenhuma linha marcada parcial e nenhuma inscrição sem
 * correspondência no catálogo). Caso contrário, equipes sem correspondência
 * permanecem 'unknown' — a UI as trata como participação desconhecida.
 */
export function applyOutComplement(
  entries: TeamsCatalogEntry[],
  universeRows: readonly UniverseTeamRow[],
): TeamsCatalogEntry[] {
  const catalogIds = new Set(entries.map((entry) => entry.id))
  const hasUnmatchedEntry = universeRows.some((row) => !catalogIds.has(row.id))
  const hasPartialRow = universeRows.some((row) => row.isPartial)
  const trustworthy = universeRows.length > 0 && !hasUnmatchedEntry && !hasPartialRow
  if (trustworthy) {
    for (const entry of entries) if (entry.participation === 'unknown') entry.participation = 'out'
  }
  return entries
}

/** Carimba motor de cadastro (rótulo explícito, sem fallback silencioso). */
export function applyRegistryEngines(
  entries: TeamsCatalogEntry[],
  registryById: ReadonlyMap<string, string>,
): TeamsCatalogEntry[] {
  for (const entry of entries) {
    if (entry.engineLabel) continue
    const registryName = registryById.get(entry.team.engineId)
    if (registryName) {
      entry.engineLabel = registryName
      entry.engineLabelSource = 'registry'
    }
  }
  return entries
}

export interface TeamsCatalogFilterInput {
  entries: readonly TeamsCatalogEntry[]
  filter: TeamsCatalogFilter
  query: string
  country: string
  /** 'all' ignora participação; 'in'/'out' exigem status confirmado. */
}

export function filterTeamsCatalog({
  entries,
  filter,
  query,
  country,
}: TeamsCatalogFilterInput): TeamsCatalogEntry[] {
  const normalized = normalizeUniverseSearch(query)
  return entries
    .filter((entry) => {
      if (filter === 'in' && entry.participation !== 'in') return false
      if (filter === 'out' && entry.participation !== 'out') return false
      if (country && entry.pais !== country) return false
      if (!normalized) return true
      const haystack = normalizeUniverseSearch(
        [entry.nome, entry.codigo, entry.pais, entry.codigoPais, entry.engineLabel ?? ''].join(' '),
      )
      return haystack.includes(normalized)
    })
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
}

export function countByParticipation(entries: readonly TeamsCatalogEntry[]): {
  all: number
  inSeason: number | null
  outOfSeason: number | null
} {
  let inSeason = 0
  let outOfSeason = 0
  let unknown = 0
  for (const entry of entries) {
    if (entry.participation === 'in') inSeason += 1
    else if (entry.participation === 'out') outOfSeason += 1
    else unknown += 1
  }
  return {
    all: entries.length,
    inSeason: unknown === 0 ? inSeason : null,
    outOfSeason: unknown === 0 ? outOfSeason : null,
  }
}

export const TEAMS_CATALOG_PAGE_SIZE = 6

export function paginateTeamsCatalog(
  entries: readonly TeamsCatalogEntry[],
  page: number,
): { items: TeamsCatalogEntry[]; totalPages: number; page: number } {
  const totalPages = Math.max(1, Math.ceil(entries.length / TEAMS_CATALOG_PAGE_SIZE))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const start = (safePage - 1) * TEAMS_CATALOG_PAGE_SIZE
  return {
    items: entries.slice(start, start + TEAMS_CATALOG_PAGE_SIZE),
    totalPages,
    page: safePage,
  }
}
