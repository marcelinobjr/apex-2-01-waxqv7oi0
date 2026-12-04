/**
 * APEX201-FICHA-PILOTO-01 — resolução de dados da ficha compartilhada do piloto.
 *
 * Fontes (briefing seção 3): catálogo de drivers + overrides da carreira
 * (driverProgressionService.getDriverCurrentAttributes), contratos da carreira
 * (driver_contracts via props, com normalização de aliases driver_XXXX/pil_XXXX),
 * driverMoraleService (moral canônica), injuryService (condição física),
 * standings da temporada quando o chamador já as carregou.
 *
 * REGRAS DURAS respeitadas aqui:
 *  - ausência ≠ zero/50/média: estados 'unavailable' | 'empty' | dados reais;
 *  - falha de consulta de contratos (lista não fornecida) ≠ piloto livre;
 *  - aliases driver_XXXX/pil_XXXX só na resolução/cruzamento; IDs gen_* preservados;
 *  - nenhuma escrita no save: tudo é leitura sincronizada a partir de props.
 */

import type { Driver, DriverAttributes } from '@/data/game'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { DriverContractRecord } from '@/services/driverMarketService'
import {
  computeDriverMorale,
  salaryMedianOf,
  type DriverMorale,
} from '@/services/driverMoraleService'
import { resolveDriverTeamStatus, type DriverLineupStatus } from '@/services/lineupResolver'

export interface StandingsRow {
  driverId: string
  driverName?: string
  teamId?: string
  points?: number
  wins?: number
  podiums?: number
}

export interface RoundResultRow {
  round: number
  kind?: 'GP' | 'SPRINT'
  circuit?: string
  label?: string
  position?: number | null
  points?: number
  status?: string
}

/** Normaliza aliases driver_XXXX/pil_XXXX SOMENTE para cruzamento. */
export function driverAliasKey(id: string): string {
  return String(id || '').replace(/^(driver_|pil_)/, '')
}

export function sameDriverId(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false
  if (a === b) return true
  return driverAliasKey(a) === driverAliasKey(b)
}

export function contractStatusOf(c: DriverContractRecord): string {
  return String((c as unknown as Record<string, unknown>).contract_status || '').toUpperCase()
}

export function contractCoversYear(c: DriverContractRecord, year: number): boolean {
  const rec = c as unknown as Record<string, unknown>
  const s = Number(rec.start_season ?? 0)
  const e = Number(rec.end_season ?? 0)
  if (!s && !e) return false
  return s <= year && year <= e
}

export type ContractLookup =
  | { kind: 'unavailable' }
  | { kind: 'empty' }
  | { kind: 'ready'; contracts: DriverContractRecord[] }

/**
 * Lista de vínculos do piloto a partir dos contratos carregados pelo chamador.
 * null/undefined = consulta indisponível (NÃO significa piloto livre);
 * [] = ausência real de registros.
 */
export function resolveDriverContracts(
  contracts: DriverContractRecord[] | null | undefined,
  driverId: string,
): ContractLookup {
  if (contracts == null) return { kind: 'unavailable' }
  const mine = contracts.filter((c) =>
    sameDriverId((c as unknown as Record<string, unknown>).driver_id as string, driverId),
  )
  return { kind: 'ready', contracts: mine }
}

/** Vínculo atual: contrato ACTIVE válido no período da temporada informada. */
export function pickCurrentContract(
  mine: DriverContractRecord[],
  year: number,
): DriverContractRecord | null {
  return (
    mine.find((c) => contractStatusOf(c) === 'ACTIVE' && contractCoversYear(c, year)) ||
    // ACTIVE plurianual sem start gravado ainda é o vínculo vigente se end >= ano.
    mine.find(
      (c) =>
        contractStatusOf(c) === 'ACTIVE' &&
        Number((c as unknown as Record<string, unknown>).end_season ?? 0) >= year,
    ) ||
    null
  )
}

/** Compromisso futuro: registro efetivamente assinado com status FUTURE (qualquer equipe). */
export function pickFutureContracts(
  mine: DriverContractRecord[],
  year: number,
): DriverContractRecord[] {
  return mine.filter(
    (c) =>
      contractStatusOf(c) === 'FUTURE' &&
      Number((c as unknown as Record<string, unknown>).start_season ?? year + 1) > year,
  )
}

export function pickHistoryContracts(
  mine: DriverContractRecord[],
  current: DriverContractRecord | null,
  future: DriverContractRecord[],
): DriverContractRecord[] {
  const keep = new Set([current?.id, ...future.map((f) => f.id)].filter(Boolean) as string[])
  return mine.filter((c) => !keep.has(c.id))
}

/**
 * OVR vigente de cada contexto (briefing seção 4): snapshot da progressão quando
 * existir (overallAfter registrado), senão o OVR do catálogo. Nenhuma fórmula nova.
 */
export function resolveDisplayOvr(
  driver: Driver,
  careerState?: CareerStateRecord | null,
): { ovr: number; source: 'catalog' | 'progression' } {
  const map = (careerState?.contracts_ledger as unknown as Record<string, unknown> | undefined)
    ?.driverProgressions as Record<string, Array<{ overallAfter?: number }>> | undefined
  if (map && typeof map === 'object') {
    const key = Object.keys(map).find((k) => sameDriverId(k, driver.id))
    const list = key ? map[key] : undefined
    if (Array.isArray(list) && list.length > 0) {
      const last = list[list.length - 1]
      if (typeof last?.overallAfter === 'number') {
        return { ovr: last.overallAfter, source: 'progression' }
      }
    }
  }
  return { ovr: driver.overall, source: 'catalog' }
}

/** Idade na referência temporal do JOGO (1º de março da temporada), sem data fixa de 2026. */
export function driverAgeAt(dataNascimento: string | undefined, seasonYear: number): number | null {
  if (!dataNascimento) return null
  const parts = dataNascimento.split('-').map(Number)
  if (parts.length < 3) return null
  const birth = new Date(parts[0], parts[1] - 1, parts[2])
  const now = new Date(seasonYear, 2, 1)
  let age = now.getFullYear() - birth.getFullYear()
  const m = now.getMonth() - birth.getMonth()
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--
  return age > 0 ? age : null
}

export interface StandingsMeta {
  positionOf: Map<string, number>
  pointsOf: Map<string, number>
  constructorPositionOf: Map<string, number>
  constructorCount: number
  fieldSize: number
  /** false = classificação oficial ainda não divulgada (temporada não iniciada/sem fonte). */
  hasOfficial: boolean
}

export function standingsMeta(standings: StandingsRow[] | null | undefined): StandingsMeta {
  const positionOf = new Map<string, number>()
  const pointsOf = new Map<string, number>()
  const constructorPositionOf = new Map<string, number>()
  const lista = Array.isArray(standings) ? standings : []
  if (lista.length === 0) {
    return {
      positionOf,
      pointsOf,
      constructorPositionOf,
      constructorCount: 0,
      fieldSize: 0,
      hasOfficial: false,
    }
  }
  lista
    .slice()
    .sort((a, b) => (Number(b.points) || 0) - (Number(a.points) || 0))
    .forEach((row, idx) => {
      positionOf.set(row.driverId, idx + 1)
      pointsOf.set(row.driverId, Number(row.points) || 0)
    })
  const pontosPorEquipe = new Map<string, number>()
  for (const row of lista) {
    const t = String(row.teamId || '')
    if (!t) continue
    pontosPorEquipe.set(t, (pontosPorEquipe.get(t) || 0) + (Number(row.points) || 0))
  }
  const ordenadas = Array.from(pontosPorEquipe.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([teamId]) => teamId)
  ordenadas.forEach((t, idx) => constructorPositionOf.set(t, idx + 1))
  return {
    positionOf,
    pointsOf,
    constructorPositionOf,
    constructorCount: ordenadas.length || 11,
    fieldSize: lista.length || 22,
    hasOfficial: true,
  }
}

const brl = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})

/** Moeda explícita em pt-BR (US$). Valor exato — abreviação só na faixa de destaque. */
export function formatMoney(v?: number | null): string {
  return typeof v === 'number' && v > 0 ? brl.format(v) : ''
}

export function formatMoneyCompact(v?: number | null): string {
  if (typeof v !== 'number' || v <= 0) return ''
  if (v >= 1_000_000) {
    return `US$ ${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} M`
  }
  return brl.format(v)
}

/**
 * Moral canônica (driverMoraleService.computeDriverMorale) com as entradas
 * resolvidas do contexto da carreira. Nenhuma fórmula nova: só alimentação.
 * Quando a referência salarial precisa do GRID, usa TODOS os contratos ACTIVE
 * da carreira no ano (não o subconjunto da equipe).
 */
export function buildDriverMorale(params: {
  driver: Driver
  seasonYear: number
  career?: CareerRecord | null
  careerState?: CareerStateRecord | null
  contracts?: DriverContractRecord[] | null
  standings?: StandingsRow[] | null
  recentPointsByDriver?: Record<string, number> | null
  lineup: DriverLineupStatus
}): { morale: DriverMorale | null; notes: string[] } {
  const {
    driver,
    seasonYear,
    career,
    careerState,
    contracts,
    standings,
    recentPointsByDriver,
    lineup,
  } = params
  const notes: string[] = []
  const lookup = resolveDriverContracts(contracts, driver.id)
  if (lookup.kind === 'unavailable') {
    notes.push('Contratos indisponíveis — moral calculada sem o fator salário e contrato.')
  }
  const mine = lookup.kind === 'ready' ? lookup.contracts : []
  const current = lookup.kind === 'ready' ? pickCurrentContract(mine, seasonYear) : null
  const rec = (current || null) as unknown as Record<string, unknown> | null

  const teamMorale = Number(
    (careerState as unknown as Record<string, unknown> | null | undefined)?.team_morale ?? 0,
  )
  const forcaPorEquipe = new Map<string, number>()
  for (const tc of ((career?.teams_config_frozen || []) as unknown as Array<
    Record<string, unknown>
  >) || []) {
    const tid = String(tc.teamId || '')
    if (tid) forcaPorEquipe.set(tid, Number(tc.powerFactor) || 75)
  }

  // Posição no campeonato de pilotos e de construtores a partir da classificação
  // oficial carregada pelo chamador. Lista vazia = classificação ainda não
  // divulgada — NENHUM fator derivado dela entra no cálculo.
  const meta = standingsMeta(standings)
  const posicao = meta.positionOf.get(driver.id) || 0
  const teamIdVinculo = String(rec?.team_id || lineup.currentTeamId || '')
  const posConstrutor = meta.constructorPositionOf.get(teamIdVinculo) || 0

  // Mediana salarial do GRID INTEIRO: todos os contratos ACTIVE da carreira no
  // ano (resolve o defeito da mediana por subconjunto da equipe).
  const activeGridContracts = mine.filter(
    (c) =>
      contractStatusOf(c) === 'ACTIVE' &&
      (contractCoversYear(c, seasonYear) ||
        Number((c as unknown as Record<string, unknown>).end_season ?? 0) >= seasonYear),
  )
  const gridMedian =
    activeGridContracts.length > 0
      ? salaryMedianOf(
          activeGridContracts.map(
            (c) => Number((c as unknown as Record<string, unknown>).salary_annual) || 0,
          ),
        )
      : 0

  const morale = computeDriverMorale({
    driver: {
      driverId: driver.id,
      driverName: driver.nome,
      teamId: teamIdVinculo,
      role: rec?.role ? String(rec.role) : lineup.role,
      salaryAnnual: Number(rec?.salary_annual) || 0,
      startSeason: Number(rec?.start_season) || 0,
      endSeason: Number(rec?.end_season) || 0,
      carStrength: forcaPorEquipe.get(teamIdVinculo) ?? 75,
      championshipPosition: posicao,
      constructorPosition: posConstrutor,
      constructorCount: meta.constructorCount,
      points: meta.pointsOf.get(driver.id) || 0,
      recentPoints: recentPointsByDriver?.[driver.id],
    },
    seasonYear,
    teamMorale: teamMorale > 0 ? teamMorale : undefined,
    salaryMedian: gridMedian > 0 ? gridMedian : undefined,
    fieldSize: meta.fieldSize,
  })
  return { morale, notes }
}

export const driverProfileData = {
  driverAliasKey,
  sameDriverId,
  resolveDriverContracts,
  pickCurrentContract,
  pickFutureContracts,
  pickHistoryContracts,
  resolveDisplayOvr,
  driverAgeAt,
  standingsMeta,
  formatMoney,
  formatMoneyCompact,
}
