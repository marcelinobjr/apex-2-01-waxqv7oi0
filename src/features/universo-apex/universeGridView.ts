import type { CareerRecord } from '@/services/career'
import type { UniverseTeamRow } from './universeGridModel'

export const UNIVERSE_PAGE_SIZE = 6

/** Filter first, then page. A stale page is clamped after a smaller result. */
export function paginateUniverseRows(rows: UniverseTeamRow[], requestedPage: number) {
  const totalPages = Math.max(1, Math.ceil(rows.length / UNIVERSE_PAGE_SIZE))
  const requested = Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1
  const page = Math.max(1, Math.min(requested, totalPages))
  const offset = (page - 1) * UNIVERSE_PAGE_SIZE
  return {
    page,
    totalPages,
    total: rows.length,
    first: rows.length ? offset + 1 : 0,
    last: Math.min(offset + UNIVERSE_PAGE_SIZE, rows.length),
    rows: rows.slice(offset, offset + UNIVERSE_PAGE_SIZE),
  }
}

export function universeContextLabel(career: CareerRecord): string {
  const names: Record<string, string> = {
    f1_oficial: 'F1 Oficial',
    grid_expandido: 'Grid Expandido',
    livre: 'Universo Livre',
  }
  const universe = names[career.universe_type] || 'Universo da carreira'
  const year = [career.current_year, career.initial_year].find(
    (value) => Number.isInteger(value) && value > 0,
  )
  return year ? `${universe} · Temporada ${year}` : `${universe} · Temporada não informada`
}
