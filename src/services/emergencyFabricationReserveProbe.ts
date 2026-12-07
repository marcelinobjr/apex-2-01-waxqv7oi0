/**
 * src/services/emergencyFabricationReserveProbe.ts
 *
 * APEX 2.01 — E4.3B.2 — SONDA DA RESERVA ELEGÍVEL NO ESTOQUE FÍSICO.
 *
 * A modalidade emergencial só existe quando a equipe NÃO tem reserva elegível
 * da família. O servidor (industrial_orders_emergency.js) decide isso lendo
 * `car_components` com critérios canônicos. Aqui reproduzimos LITERALMENTE
 * esses critérios para PRÉ-VISUALIZAÇÃO — o servidor continua sendo a
 * autoridade e revalida tudo dentro da transação.
 *
 * Critérios (espelho exato do hook):
 *   career_id, team_id, season_year, component_type iguais
 *   status = 'AVAILABLE_BENCH'
 *   is_installed = false
 *   condition_pct > 25   (PHYSICAL_INVENTORY_MIN_CONDITION_PCT)
 *
 * Se a leitura falhar, devolvemos null: "não verificado". Nunca presumimos
 * ausência de reserva — presumir é justamente o defeito que esta etapa corrige.
 */

import { PHYSICAL_INVENTORY_MIN_CONDITION_PCT } from '@/services/physicalComponentInventory'
import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'

export interface ReserveProbeInput {
  careerId: string
  teamId: string
  seasonYear: number
  componentType: ChassisComponentCostKey
}

export interface ReserveProbeResult {
  /** True quando há pelo menos uma unidade que bloqueia a emergencial. */
  hasEligibleReserve: boolean
  /** Serial da primeira unidade elegível (para a mensagem ao usuário). */
  serial: string | null
  /** Integridade da unidade encontrada. */
  conditionPct: number | null
}

/** Limite canônico: integridade ESTRITAMENTE acima de 25% conta como reserva. */
export const RESERVE_MIN_CONDITION_PCT = PHYSICAL_INVENTORY_MIN_CONDITION_PCT

/** Interface mínima do cliente usada aqui (permite injeção em suítes). */
interface ProbeClient {
  collection: (name: string) => {
    getList: (page: number, perPage: number, opts?: Record<string, unknown>) => Promise<unknown>
  }
}

let clientOverride: ProbeClient | null = null

/** Apenas para suítes isoladas: injeta cliente falso, sem I/O real. */
export function __setReserveProbeClientForTests(client: ProbeClient | null): void {
  clientOverride = client
}

async function getProbeClient(): Promise<ProbeClient> {
  if (clientOverride) return clientOverride
  const mod = await import('@/lib/pocketbase/client')
  return mod.default as unknown as ProbeClient
}

/**
 * Consulta a reserva elegível da família.
 * Devolve null quando NÃO foi possível verificar (erro, escopo incompleto).
 */
export async function probeEligibleReserve(
  input: ReserveProbeInput,
): Promise<ReserveProbeResult | null> {
  const { careerId, teamId, seasonYear, componentType } = input
  if (!careerId || !teamId || !Number.isFinite(seasonYear) || seasonYear <= 0) return null

  try {
    const pb = await getProbeClient()
    const page = (await pb.collection('car_components').getList(1, 1, {
      filter:
        `career_id = "${careerId}" && team_id = "${teamId}" && ` +
        `season_year = ${seasonYear} && component_type = "${componentType}" && ` +
        `status = "AVAILABLE_BENCH" && is_installed = false && ` +
        `condition_pct > ${RESERVE_MIN_CONDITION_PCT}`,
    })) as { items?: Array<Record<string, unknown>> }

    const items = Array.isArray(page?.items) ? page.items : []
    if (items.length === 0) {
      return { hasEligibleReserve: false, serial: null, conditionPct: null }
    }
    const first = items[0]
    return {
      hasEligibleReserve: true,
      serial: typeof first.physical_serial === 'string' ? first.physical_serial : null,
      conditionPct: Number(first.condition_pct ?? 0),
    }
  } catch {
    // Sem leitura confiável → "não verificado". Nunca presumir ausência.
    return null
  }
}
