// src/services/canonicalNameResolver.ts
// SEASON-2027-NAMES-REPAIR-01 — Resolvedor canônico de nomes de pilotos e equipes.
// Prioridade obrigatória: catálogo estático (src/data/game) → coleções drivers/teams
// do banco (display_name) → fallback (ID). Cache em memória por sessão para não
// multiplicar requisições. NUNCA hardcode de nomes/IDs: tudo vem das fontes canônicas.

import pb from '@/lib/pocketbase/client'
import { drivers as catalogDrivers, teams as catalogTeams, findCanonicalDriver } from '@/data/game'

const TEAM_ID_LIKE = /^team_\d+$/i
const DRIVER_ID_LIKE = /^(?:pil|drv|driver)_\d+$/i

export interface CanonicalTeamIdentity {
  teamId: string
  name: string
  code: string
}

const driverNameCache = new Map<string, string>()
const teamIdentityCache = new Map<string, CanonicalTeamIdentity>()

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/** Nome ausente, vazio ou que ainda é um ID técnico (team_9 / pil_0062). */
export function isMissingOrIdLikeName(value: string | null | undefined): boolean {
  const s = (value ?? '').trim()
  if (!s) return true
  return TEAM_ID_LIKE.test(s) || DRIVER_ID_LIKE.test(s)
}

function catalogDriverName(driverId: string): string | null {
  if (!driverId) return null
  try {
    const canon = findCanonicalDriver(driverId)
    if (canon?.nome) return canon.nome
  } catch {
    /* catálogo indisponível — segue para cache/banco */
  }
  return catalogDrivers.find((d) => d.id === driverId)?.nome || null
}

function catalogTeamIdentity(teamId: string): CanonicalTeamIdentity | null {
  if (!teamId) return null
  const t = catalogTeams.find((x) => x.id === teamId)
  if (!t?.nome) return null
  return { teamId, name: t.nome, code: (t as unknown as { codigo?: string }).codigo || '' }
}

/** IDs que ainda não têm resolução garantida (nem catálogo, nem cache). */
export function pendingDriverIds(driverIds: string[]): string[] {
  return [
    ...new Set(driverIds.filter((id) => id && !catalogDriverName(id) && !driverNameCache.has(id))),
  ]
}

export function pendingTeamIds(teamIds: string[]): string[] {
  return [
    ...new Set(
      teamIds.filter((id) => id && !catalogTeamIdentity(id) && !teamIdentityCache.has(id)),
    ),
  ]
}

/**
 * Pré-aquece o cache consultando as coleções drivers/teams do backend em lotos.
 * Negativo também é cacheado (string vazia) para não repetir requisição.
 */
export async function preloadCanonicalNames(params: {
  driverIds?: string[]
  teamIds?: string[]
}): Promise<void> {
  const drvIds = pendingDriverIds(params.driverIds || [])
  const tmIds = pendingTeamIds(params.teamIds || [])

  await Promise.all([
    ...chunk(drvIds, 25).map(async (batch) => {
      try {
        const filter = batch.map((id) => `driver_id = "${id}"`).join(' || ')
        const rows = await pb
          .collection('drivers')
          .getFullList<{ driver_id: string; display_name: string }>({ filter })
        for (const r of rows) {
          if (r.driver_id) driverNameCache.set(r.driver_id, r.display_name || '')
        }
      } catch {
        /* banco indisponível — fallback ID preservado */
      }
      for (const id of batch) if (!driverNameCache.has(id)) driverNameCache.set(id, '')
    }),
    ...chunk(tmIds, 25).map(async (batch) => {
      try {
        const filter = batch.map((id) => `team_id = "${id}"`).join(' || ')
        const rows = await pb
          .collection('teams')
          .getFullList<{ team_id: string; display_name: string; code: string }>({ filter })
        for (const r of rows) {
          if (r.team_id)
            teamIdentityCache.set(r.team_id, {
              teamId: r.team_id,
              name: r.display_name || '',
              code: r.code || '',
            })
        }
      } catch {
        /* banco indisponível — fallback ID preservado */
      }
      for (const id of batch)
        if (!teamIdentityCache.has(id))
          teamIdentityCache.set(id, { teamId: id, name: '', code: '' })
    }),
  ])
}

/** Resolução síncrona de piloto: catálogo → cache do banco → fallback (ID). */
export function resolveCanonicalDriverName(
  driverId: string | null | undefined,
  fallback?: string,
): string {
  if (!driverId) return fallback || ''
  const cat = catalogDriverName(driverId)
  if (cat) return cat
  const cached = driverNameCache.get(driverId)
  if (cached) return cached
  return fallback || driverId
}

/** Resolução síncrona de equipe: catálogo → cache do banco → null. */
export function resolveCanonicalTeamIdentity(
  teamIdOrIdLikeName: string | null | undefined,
): CanonicalTeamIdentity | null {
  if (!teamIdOrIdLikeName) return null
  const cat = catalogTeamIdentity(teamIdOrIdLikeName)
  if (cat) return cat
  return teamIdentityCache.get(teamIdOrIdLikeName) || null
}

/** teamName final: se o valor persistido é ID-like/vazio, resolve; senão preserva. */
export function resolvePersistedTeamName(
  teamId: string | null | undefined,
  persistedName: string | null | undefined,
): string {
  if (!isMissingOrIdLikeName(persistedName)) return (persistedName as string).trim()
  const resolved =
    resolveCanonicalTeamIdentity(teamId)?.name || resolveCanonicalTeamIdentity(persistedName)?.name
  return resolved || (persistedName as string) || teamId || ''
}

/** teamCode final: se o valor persistido é ID-like/vazio, resolve; senão preserva. */
export function resolvePersistedTeamCode(
  teamId: string | null | undefined,
  persistedCode: string | null | undefined,
): string {
  const s = (persistedCode ?? '').trim()
  if (s && !TEAM_ID_LIKE.test(s)) return s
  return resolveCanonicalTeamIdentity(teamId)?.code || s || ''
}

/** Varre um payload arbitrário (results, weekendProgress…) coletando IDs canônicos. */
export function collectCanonicalNameIds(value: unknown): {
  driverIds: string[]
  teamIds: string[]
} {
  const driverIds = new Set<string>()
  const teamIds = new Set<string>()
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (typeof v === 'string') {
        if ((k === 'driverId' || k === 'driver_id') && v) driverIds.add(v)
        if ((k === 'teamId' || k === 'team_id') && v) teamIds.add(v)
      } else {
        visit(v)
      }
    }
  }
  visit(value)
  return { driverIds: [...driverIds], teamIds: [...teamIds] }
}
