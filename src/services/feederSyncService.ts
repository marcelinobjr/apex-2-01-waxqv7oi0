/**
 * feederSyncService.ts — APEX GP Manager 2.0
 * TICKET: FEEDER-SYNC-02 (12/11/2026)
 *
 * PROBLEMA QUE ESTE ARQUIVO RESOLVE
 * --------------------------------
 * Medido na carreira dz6x70tw5ce3vbr em 12/11/2026:
 *   F1 já tinha 6 etapas homologadas;
 *   F2 tinha 3 rodadas disputadas e ainda faltava 1;
 *   F3 tinha 2 rodadas disputadas e ainda faltava 1;
 *   e o grid do F3 estava com 13 pilotos em vez de 20.
 *
 * O avanço progressivo já existia (`processFeederProgressiveRound`), mas:
 *   (a) só processava a rodada cujo `f1Round` batia EXATAMENTE com o calendário — uma etapa
 *       fechada por outro caminho deixava a rodada da base perdida para sempre (corrigido em
 *       FEEDER-CATCHUP-01, que passou a acumular as rodadas elegíveis);
 *   (b) o grid só era saneado/completado DENTRO do processamento de uma rodada. Se não havia
 *       rodada a processar, o grid torto permanecia — foi assim que ficaram 7 titulares de F1
 *       no F3 e 13 pilotos em vez de 20.
 *
 * O QUE ESTE SERVIÇO FAZ
 * ----------------------
 * Roda o ciclo completo do motor de base uma vez, de forma IDEMPOTENTE:
 *   1. `ensureFeederSeasonInitialized` — sanea o grid (tira titular de F1 e aposentado),
 *      COMPLETA até o tamanho regulamentar gerando rookies pelo gerador do próprio jogo, e
 *      registra os rookies novos no `contracts_ledger`.
 *   2. `processFeederProgressiveRound` — recupera as rodadas em atraso (catch-up).
 *
 * Nada é inventado aqui: quem simula é `simulateTierRound`, quem gera rookie é
 * `rookieGenerationService`, quem sanea o grid é `isF1RaceSeatDriver`. Este arquivo só
 * sequencia as chamadas.
 */

import pb from '@/lib/pocketbase/client'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import { feederSeriesService } from '@/services/feederSeriesService'
import { FEEDER_SERIES_CONFIG } from '@/config/feederSeriesConfig'

export interface FeederSyncResult {
  ok: boolean
  gridF2Antes: number
  gridF2Depois: number
  gridF3Antes: number
  gridF3Depois: number
  rodadasRecuperadas: string[]
  mensagem: string
}

let sincronizando = false

/**
 * Executa a sincronização do estado das categorias de base com o calendário da F1.
 * Segura para chamar em toda abertura de tela: sai na hora se já não houver nada a fazer.
 */
export async function sincronizarCategoriasDeBase(
  career: CareerRecord,
  seasonYear: number,
  f1RoundAtual: number,
): Promise<FeederSyncResult | null> {
  if (sincronizando) return null
  sincronizando = true
  try {
    const state = await pb
      .collection('career_state')
      .getFirstListItem<CareerStateRecord>(`career_id = "${career.id}"`)
    const ledger = ((state as unknown as Record<string, unknown>).contracts_ledger || {}) as Record<
      string,
      any
    >
    const fs = ledger.feederState
    if (!fs || !fs.tiers || !fs.tiers.F2 || !fs.tiers.F3) {
      return null
    }

    const gridF2Antes = (fs.tiers.F2.gridDriverIds || []).length
    const gridF3Antes = (fs.tiers.F3.gridDriverIds || []).length

    const adapter = {
      findReceiptByIdempotencyKey: async (key: string) => {
        try {
          const userId = pb.authStore.record?.id
          const userFilter = userId ? ` && user_id = "${userId}"` : ''
          const recs = await pb.collection('career_receipts').getFullList({
            filter: `career_id = "${career.id}" && idempotency_key = "${key}"${userFilter}`,
          })
          return recs[0] || null
        } catch {
          return null
        }
      },
      createReceipt: async (rec: Record<string, unknown>) => {
        try {
          return await pb.collection('career_receipts').create(rec as never)
        } catch {
          return null
        }
      },
      updateCareerState: async (id: string, changes: Partial<CareerStateRecord>) => {
        return await pb.collection('career_state').update(id, changes as never)
      },
      getCareerState: async (id: string) => {
        return await pb.collection('career_state').getOne<CareerStateRecord>(id)
      },
    }

    // 1. Saneia e completa os grids até o tamanho regulamentar (gera rookies se faltar gente).
    await feederSeriesService.ensureFeederSeasonInitialized({
      career,
      careerState: state,
      seasonYear,
      adapter,
    })

    // 2. Relê o estado — o passo 1 pode ter gravado rookies novos no ledger.
    const statePosInit = await pb
      .collection('career_state')
      .getFirstListItem<CareerStateRecord>(`career_id = "${career.id}"`)

    // 3. Recupera rodadas em atraso.
    const prog = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear,
      f1Round: f1RoundAtual,
      careerState: statePosInit,
      adapter,
    })

    const fsDepois = (prog.updatedCareerState as unknown as Record<string, any>)?.contracts_ledger
      ?.feederState
    const gridF2Depois = (fsDepois?.tiers?.F2?.gridDriverIds || []).length
    const gridF3Depois = (fsDepois?.tiers?.F3?.gridDriverIds || []).length

    const alvoF2 = FEEDER_SERIES_CONFIG.tiers.F2.gridSize
    const alvoF3 = FEEDER_SERIES_CONFIG.tiers.F3.gridSize
    const pendencias: string[] = []
    if (gridF2Depois !== alvoF2) pendencias.push(`F2 com ${gridF2Depois}/${alvoF2}`)
    if (gridF3Depois !== alvoF3) pendencias.push(`F3 com ${gridF3Depois}/${alvoF3}`)

    return {
      ok: pendencias.length === 0,
      gridF2Antes,
      gridF2Depois,
      gridF3Antes,
      gridF3Depois,
      rodadasRecuperadas: prog.simulatedTiers || [],
      mensagem:
        pendencias.length === 0
          ? 'Categorias de base sincronizadas com a F1.'
          : 'Sincronizado parcialmente: ' + pendencias.join(' · '),
    }
  } catch (err) {
    console.warn('[FEEDER-SYNC-02] Falha ao sincronizar categorias de base:', err)
    return null
  } finally {
    sincronizando = false
  }
}

export const feederSyncService = { sincronizarCategoriasDeBase }
