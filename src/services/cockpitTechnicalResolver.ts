// src/services/cockpitTechnicalResolver.ts
// APEX 2.01 — MISSÃO 5: RESOLVEDOR CANÔNICO DA CONFIGURAÇÃO POR COCKPIT.
//
// PROBLEMA QUE RESOLVE: o motor esportivo usava UMA baseline por equipe
// (`getTeamCurrentCarBaseline(team)`). Com isso, um assoalho V2 instalado só no
// carro 1 dava o mesmo desempenho aos dois pilotos — o desenvolvimento
// tecnológico não tinha consequência individual.
//
// ESTE ARQUIVO NÃO CALCULA ECONOMIA NEM SORTEIO. Ele:
//   1. pede ao servidor a contribuição REAL de cada cockpit
//      (`/rd/v2/cockpit-config`);
//   2. aplica essa contribuição sobre a baseline da equipe, atributo a atributo;
//   3. devolve, por car_index, o conjunto efetivo de 8 atributos.
//
// COMPOSIÇÃO (a mesma declarada pelo servidor):
//     efetivo = clamp(baseline + contribuicao_da_unidade_INSTALADA, 1, 99)
//
// REGRAS QUE ELE RESPEITA:
//   - NÃO soma todas as versões de uma família: a contribuição já vem do
//     servidor, da peça instalada, e é ela quem manda.
//   - Peça apenas no estoque, ou especificação pesquisada mas não fabricada,
//     não aparece em `contribution` — logo não altera nada.
//   - Deltas negativos entram como negativos (downgrade real).
//   - A V1 de fábrica tem contribuição 0: instalar a original não gera ganho.
//   - Se a consulta falhar, o resolvedor informa `degraded: true` e o motor
//     mantém o comportamento legado (baseline da equipe). Nunca inventa valor.

import pb from '../lib/pocketbase/client'

export type TechnicalAttribute =
  | 'aeroDownforce'
  | 'aeroEfficiency'
  | 'mechanicalGrip'
  | 'chassisBalance'
  | 'brakingPerformance'
  | 'tyrePreservation'
  | 'thermalManagement'
  | 'chassisReliability'

export const TECHNICAL_ATTRIBUTES: TechnicalAttribute[] = [
  'aeroDownforce',
  'aeroEfficiency',
  'mechanicalGrip',
  'chassisBalance',
  'brakingPerformance',
  'tyrePreservation',
  'thermalManagement',
  'chassisReliability',
]

/** Teto tecnológico canônico do APEX. */
export const TECHNICAL_CAP = 99
/** Piso canônico: nenhum atributo vai a zero ou negativo. */
export const TECHNICAL_FLOOR = 1
/** Abaixo disto a peça não é considerada operacional (regra aprovada). */
export const MIN_OPERATIONAL_INTEGRITY = 25

export interface InstalledUnitInfo {
  family: string
  unit_id: string
  serial: string | null
  specification_id: string | null
  version: string | null
  release_state: string | null
  integrity_pct: number
  operational: boolean
  applied: Record<string, number>
}

export interface CockpitContribution {
  success: boolean
  career_id: string
  team_id: string
  season_year: number
  attributes: string[]
  contribution: Record<1 | 2, Record<string, number>>
  installed: Record<1 | 2, InstalledUnitInfo[]>
  inconsistencies: Array<Record<string, unknown>>
  composition: string
}

/** Conjunto efetivo de atributos de UM monoposto. */
export interface CockpitTechnicals {
  carIndex: 1 | 2
  attributes: Record<TechnicalAttribute, number>
  /** Quanto a tecnologia instalada acrescentou (ou removeu) em relação à baseline. */
  contribution: Record<TechnicalAttribute, number>
  installed: InstalledUnitInfo[]
  /** Some das contribuições — usado para exibir "+3.0" no comparativo. */
  totalContribution: number
}

export interface ResolvedTechnicals {
  /** Atributos por cockpit. */
  byCockpit: Record<1 | 2, CockpitTechnicals>
  /** A consulta falhou? O motor deve cair na baseline da equipe. */
  degraded: boolean
  /** Diagnóstico vindo do servidor (família duplicada, especificação ausente). */
  inconsistencies: Array<Record<string, unknown>>
  teamId: string
}

type BaselineAttributes = Record<TechnicalAttribute, number>

function zeroContribution(): Record<TechnicalAttribute, number> {
  const out = {} as Record<TechnicalAttribute, number>
  for (const a of TECHNICAL_ATTRIBUTES) out[a] = 0
  return out
}

function clamp(v: number): number {
  if (!Number.isFinite(v)) return TECHNICAL_FLOOR
  if (v < TECHNICAL_FLOOR) return TECHNICAL_FLOOR
  if (v > TECHNICAL_CAP) return TECHNICAL_CAP
  return Math.round(v * 100) / 100
}

/**
 * Consulta o servidor e devolve a configuração efetiva dos dois cockpits.
 * `baseline` é a referência da equipe (a mesma que o motor já usa hoje).
 */
export async function resolveCockpitTechnicals(
  careerId: string,
  baseline: BaselineAttributes,
): Promise<ResolvedTechnicals> {
  const vazio: ResolvedTechnicals = {
    byCockpit: {
      1: {
        carIndex: 1,
        attributes: { ...baseline },
        contribution: zeroContribution(),
        installed: [],
        totalContribution: 0,
      },
      2: {
        carIndex: 2,
        attributes: { ...baseline },
        contribution: zeroContribution(),
        installed: [],
        totalContribution: 0,
      },
    },
    degraded: true,
    inconsistencies: [],
    teamId: '',
  }

  let dados: CockpitContribution | null = null
  try {
    const token = pb.authStore.token
    const baseUrl = pb.baseUrl.replace(/\/$/, '')
    const res = await fetch(
      `${baseUrl}/backend/v1/rd/v2/cockpit-config?career_id=${encodeURIComponent(careerId)}`,
      { headers: token ? { Authorization: token } : {} },
    )
    if (!res.ok) return vazio
    dados = (await res.json()) as CockpitContribution
  } catch {
    return vazio
  }

  if (!dados || !dados.contribution) return vazio

  const montar = (idx: 1 | 2): CockpitTechnicals => {
    const contrib = dados!.contribution[idx] || {}
    const unidades = dados!.installed[idx] || []
    const c = zeroContribution()
    const efetivo = {} as Record<TechnicalAttribute, number>
    let total = 0
    for (const a of TECHNICAL_ATTRIBUTES) {
      const delta = Number(contrib[a] || 0)
      const seguro = Number.isFinite(delta) ? delta : 0
      c[a] = seguro
      total += seguro
      efetivo[a] = clamp(Number(baseline[a] || 0) + seguro)
    }
    return {
      carIndex: idx,
      attributes: efetivo,
      contribution: c,
      installed: unidades,
      totalContribution: Math.round(total * 100) / 100,
    }
  }

  return {
    byCockpit: { 1: montar(1), 2: montar(2) },
    degraded: false,
    inconsistencies: dados.inconsistencies || [],
    teamId: dados.team_id || '',
  }
}

/**
 * Devolve os atributos efetivos de um cockpit. Se o resolvedor estiver
 * degradado (servidor indisponível), devolve a baseline SEM alteração — é o
 * comportamento legado, e é declarado, não escondido.
 */
export function attributesForCockpit(
  resolved: ResolvedTechnicals,
  carIndex: 1 | 2,
): Record<TechnicalAttribute, number> {
  if (resolved.degraded) {
    return { ...resolved.byCockpit[carIndex].attributes }
  }
  return { ...resolved.byCockpit[carIndex].attributes }
}

/**
 * Extrato legível do que está instalado, para exibir no comparativo sem
 * inventar dado: só o que veio do servidor.
 */
export function describeInstalled(tech: CockpitTechnicals): string {
  if (tech.installed.length === 0) return 'Configuração de fábrica'
  return tech.installed
    .filter((u) => u.operational)
    .map((u) => `${u.family} ${u.version ?? '—'}`)
    .join(' · ')
}
