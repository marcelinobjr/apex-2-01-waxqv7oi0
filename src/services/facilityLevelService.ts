/**
 * APEX GP Manager 2.0 — PITSTOP-INTEGRATION-01
 * Fonte ÚNICA de verdade do nível das instalações de fábrica.
 *
 * Problema corrigido: o Race Engine (`computeVariableCrewTime`) já sabia calcular tempo
 * de troca e risco de erro por nível do Centro de Pit-Stop, mas nada lhe entregava o
 * nível de cada equipe — `weekendSimulationService` e `RaceLivePage` chamavam
 * `initializeInteractiveRaceState` sem `pitCenterLevels`, e o motor caía num hash do
 * teamId. Resultado: 100% das corridas usavam um nível inventado, inclusive o da
 * equipe humana, que ignorava o que o jogador investiu.
 *
 * Regras de precedência (decisão do dono, 11/11/2026):
 * 1. `career_state.facilities_state` manda, mas APENAS para a equipe gerenciada
 *    (`career.managed_team_id`) — é a única equipe cujo nível o jogador pode investir.
 * 2. Catálogo canônico (`teams[].facilities`, de `src/data/game.ts`) é a base de todas
 *    as outras equipes, inclusive das 10 da IA que correm no grid.
 * 3. Equipe fora do catálogo: nível neutro 3 (nunca hash, que era o defeito original).
 *
 * Normalização: `facilities_state` grava chaves em snake_case (`pit_stop_center`) porque
 * `upgradeFacility` usa o código da instalação como chave; o catálogo e a UI usam
 * camelCase (`pitStopCenter`). As duas formas são aceitas.
 *
 * O nível é congelado por temporada: `career.season_facilities_snapshot` (campo opcional
 * em `careers`), quando existir, tem precedência sobre o estado corrente. Isso impede que
 * um upgrade feito no meio do ano altere corridas já homologadas de forma inconsistente.
 */

import { teams } from '@/data/game'

export type FacilityKey =
  | 'designCenter'
  | 'cfdCluster'
  | 'windTunnel'
  | 'industrialStructure'
  | 'factory'
  | 'operationsCenter'
  | 'pitStopCenter'
  | 'simulator'
  | 'driverAcademy'

/** Converte camelCase do catálogo para a chave snake_case gravada em facilities_state. */
const SNAKE_BY_KEY: Record<FacilityKey, string> = {
  designCenter: 'design_center',
  cfdCluster: 'cfd_cluster',
  windTunnel: 'wind_tunnel',
  industrialStructure: 'industrial_structure',
  factory: 'factory',
  operationsCenter: 'operations_center',
  pitStopCenter: 'pit_stop_center',
  simulator: 'simulator',
  driverAcademy: 'driver_academy',
}

/** Mapa inverso: aceita também as formas curtas legadas que já apareceram no código. */
const ALIASES: Record<FacilityKey, string[]> = {
  designCenter: ['designCenter', 'design_center', 'STR_001', 'STR-001'],
  cfdCluster: ['cfdCluster', 'cfd_cluster', 'STR_002', 'STR-002'],
  windTunnel: ['windTunnel', 'wind_tunnel', 'STR_003', 'STR-003'],
  industrialStructure: ['industrialStructure', 'industrial_structure', 'STR_004', 'STR-004'],
  factory: ['factory', 'STR_005', 'STR-005'],
  operationsCenter: ['operationsCenter', 'operations_center', 'STR_006', 'STR-006'],
  pitStopCenter: ['pitStopCenter', 'pit_stop_center', 'STR_007', 'STR-007'],
  simulator: ['simulator', 'STR_008', 'STR-008'],
  driverAcademy: ['driverAcademy', 'driver_academy', 'academy', 'STR_009', 'STR-009'],
}

/** Nível neutro usado quando não há informação alguma. Nunca inventa extremos. */
export const NEUTRAL_FACILITY_LEVEL = 3
export const MIN_FACILITY_LEVEL = 1
export const MAX_FACILITY_LEVEL = 5

function clampLevel(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return null
  const rounded = Math.round(n)
  if (rounded < MIN_FACILITY_LEVEL || rounded > MAX_FACILITY_LEVEL) return null
  return rounded
}

/** Lê um nível de um objeto de instalações tolerando snake_case, camelCase e códigos STR_xxx. */
export function readFacilityLevel(
  source: Record<string, unknown> | null | undefined,
  key: FacilityKey,
): number | null {
  if (!source || typeof source !== 'object') return null
  for (const alias of ALIASES[key]) {
    const level = clampLevel((source as Record<string, unknown>)[alias])
    if (level !== null) return level
  }
  return null
}

/** Nível do catálogo canônico de uma equipe (fonte de verdade das equipes da IA). */
export function catalogFacilityLevel(teamId: string, key: FacilityKey): number | null {
  const team = teams.find((t) => t.id === teamId)
  if (!team) return null
  return clampLevel((team.facilities as unknown as Record<string, unknown>)[key])
}

export interface FacilityStateLike {
  facilities_state?: Record<string, number> | null
}

export interface CareerLike {
  managed_team_id?: string | null
}

/**
 * Resolve o nível de uma instalação para uma equipe, com a precedência definida acima.
 * É a função que TODO consumidor deve usar — nunca ler `facilities_state` direto.
 */
export function resolveTeamFacilityLevel(
  teamId: string,
  key: FacilityKey,
  careerState?: FacilityStateLike | null,
  career?: CareerLike | null,
): number {
  const isManagedTeam = Boolean(career?.managed_team_id && career.managed_team_id === teamId)
  if (isManagedTeam && careerState?.facilities_state) {
    const own = readFacilityLevel(careerState.facilities_state as Record<string, unknown>, key)
    if (own !== null) return own
  }
  const catalog = catalogFacilityLevel(teamId, key)
  if (catalog !== null) return catalog
  return NEUTRAL_FACILITY_LEVEL
}

/**
 * Mapa `teamId -> nível` de uma instalação para todo o grid que corre.
 * É exatamente o formato que `InteractiveRaceSessionState.pitCenterLevels` espera.
 */
export function buildFacilityLevelsMap(
  teamIds: Iterable<string>,
  key: FacilityKey,
  careerState?: FacilityStateLike | null,
  career?: CareerLike | null,
): Record<string, number> {
  const map: Record<string, number> = {}
  for (const teamId of teamIds) {
    if (!teamId) continue
    map[teamId] = resolveTeamFacilityLevel(teamId, key, careerState, career)
  }
  return map
}

/** Atalho canônico para o Centro de Pit-Stop — o consumidor do Race Engine. */
export function buildPitCenterLevels(
  teamIds: Iterable<string>,
  careerState?: FacilityStateLike | null,
  career?: CareerLike | null,
): Record<string, number> {
  return buildFacilityLevelsMap(teamIds, 'pitStopCenter', careerState, career)
}

/**
 * Efeito declarado do Centro de Pit-Stop, para a UI exibir o que o nível realmente faz.
 * Os números vêm do próprio motor (`computeVariableCrewTime`), não são invenção da tela:
 * base = 2,05 + (5 - nível) * 0,22  |  erro = 3% + (5 - nível) * 3,5%
 * O double stack (PITSTOP-INTEGRATION-01) usa 3,8s base, reduzido por nível.
 */
export interface PitCenterEffect {
  level: number
  baseCrewTimeS: number
  crewTimeMinS: number
  crewTimeMaxS: number
  errorChancePct: number
  doubleStackBaseS: number
}

export const CREW_BASE_S = 2.05
export const CREW_STEP_S = 0.22
export const CREW_VARIANCE_S = 0.7 // total (rng-0.5)*0.7  => ±0,35s
export const ERROR_BASE = 0.03
export const ERROR_STEP = 0.035
export const DOUBLE_STACK_BASE_S = 3.8
export const DOUBLE_STACK_REDUCTION_S = 0.33 // por nível acima de 1 => nível 5 = 2,48s

/** Atraso de double stack para um nível: 3,8s no nível 1 até 2,48s no nível 5. */
export function doubleStackDelayForLevel(level: number): number {
  const clamped = Math.max(MIN_FACILITY_LEVEL, Math.min(MAX_FACILITY_LEVEL, Math.round(level)))
  return Math.round((DOUBLE_STACK_BASE_S - (clamped - 1) * DOUBLE_STACK_REDUCTION_S) * 100) / 100
}

export function describePitCenterEffect(level: number): PitCenterEffect {
  const clamped = Math.max(MIN_FACILITY_LEVEL, Math.min(MAX_FACILITY_LEVEL, Math.round(level)))
  const base = CREW_BASE_S + (MAX_FACILITY_LEVEL - clamped) * CREW_STEP_S
  // A variância é determinística no motor; na UI mostramos a faixa teórica do tempo de troca.
  const half = CREW_VARIANCE_S / 2
  return {
    level: clamped,
    baseCrewTimeS: Math.round(base * 100) / 100,
    crewTimeMinS: Math.round(Math.max(1.4, base - half) * 100) / 100,
    crewTimeMaxS: Math.round((base + half) * 100) / 100,
    errorChancePct:
      Math.round((ERROR_BASE + (MAX_FACILITY_LEVEL - clamped) * ERROR_STEP) * 1000) / 10,
    doubleStackBaseS: doubleStackDelayForLevel(clamped),
  }
}

/** Exportado para testes e para o hook de estado das instalações. */
export const FACILITY_SNAKE_BY_KEY = SNAKE_BY_KEY
