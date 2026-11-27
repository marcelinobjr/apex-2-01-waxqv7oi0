/**
 * COMMISSIONER-SWAP-NEXTGP-01 — BACKFILL PONTUAL e IDEMPOTENTE.
 *
 * Carreira dz6x70tw5ce3vbr · Barcelona (CIR-0009), rodada 9, evento
 * pym864g66ieb607. O weekendProgress.officialGrid ainda tem Antonelli
 * (pil_0003) no Carro #2, mas desde o swap do Comissário (16:45 de 23/11)
 * o contrato ACTIVE vigente para o cockpit 2 da equipe é o de Bortoleto
 * (pil_0009). O TL1 está em 0/60 min e 0 km: nada rodado, nada retroativo.
 *
 * O que faz:
 *  1. Busca o evento da rodada 9 da carreira (id pym864g66ieb607);
 *  2. Confere os guardas (nada rodado, sem homologação, etapa Grid/SCHEDULED/BRIEFING);
 *  3. Reconcilia o officialGrid (e as listas de treino não rodadas) com os
 *     contratos ACTIVE — Bortoleto assume o Carro #2;
 *  4. Persiste o results.weekendProgress do evento (merge, idempotente).
 *
 * Rodar de novo: é no-op (grid já conforme os contratos vigentes).
 * NÃO toca em Mônaco nem em resultados homologados anteriores.
 *
 * Execução manual (o usuário roda no console do app, com a sessão ativa):
 *   window.__apexBackfillBarcelonaSwap()
 */
import pb from '@/lib/pocketbase/client'
import type { CareerRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'
import type { WeekendProgressState } from '@/services/weekendModel'
import { reconcileWeekendGridWithContracts } from '@/services/weekendGridReconciliation'

export async function backfillBarcelonaSwap(): Promise<string> {
  const CAREER_ID = 'dz6x70tw5ce3vbr'
  const EVENT_ID = 'pym864g66ieb607'

  // 1. Evento alvo
  const event = (await pb
    .collection('season_events')
    .getOne(EVENT_ID)) as unknown as SeasonEventRecord
  if (!event || event.career_id !== CAREER_ID || Number(event.round) !== 9) {
    throw new Error('Evento alvo do backfill não confere (carreira/rodada).')
  }

  // 2. Carreira
  const career = (await pb.collection('careers').getOne(CAREER_ID)) as unknown as CareerRecord

  const res = (event.results || {}) as Record<string, unknown>
  const state = (res.weekendProgress || {}) as WeekendProgressState

  // 3. Guardas rígidos, independentes do serviço
  if (res.homologatedResult || res.homologatedSprintResult || res.raceResults) {
    throw new Error('Evento já possui resultados homologados — backfill recusado.')
  }
  const fp = (state.freePracticeData || {}) as Record<string, any>
  const tl1 = fp.TL1 || {}
  const minutos = Number(tl1.timeElapsedMinutes || 0)
  const km1 = Number(tl1.sessionMileageKm?.car1 || 0)
  const km2 = Number(tl1.sessionMileageKm?.car2 || 0)
  if (minutos > 0 || km1 > 0 || km2 > 0) {
    throw new Error(`TL1 já rodou (${minutos} min, ${km1 + km2} km) — backfill recusado.`)
  }

  // 4. Reconciliação (o serviço reaplica seus próprios guardas)
  const rec = await reconcileWeekendGridWithContracts(event, career, state)
  if (!rec.reconciled) {
    return `Nada a fazer: ${rec.reason}`
  }

  // 5. Persistência — só o weekendProgress do evento alvo
  await pb.collection('season_events').update(EVENT_ID, {
    results: { ...(res as Record<string, unknown>), weekendProgress: state },
  })

  const slot2 = (state.officialGrid || []).find(
    (s: any) => Number(s?.carIndex) === 2 && String(s?.teamId) === 'team_0006',
  )
  return (
    `Backfill aplicado: ${rec.gridSlotsChanged} slot(s) do grid, ` +
    `${rec.practiceEntriesChanged} entrada(s) de treino. Carro #2 team_0006 agora: ` +
    `${(slot2 as any)?.driverName || '?'} (${(slot2 as any)?.driverId || '?'}).`
  )
}

/** Exposto no console do app (uma vez, guardado contra dupla execução simultânea). */
declare global {
  interface Window {
    __apexBackfillBarcelonaSwap?: () => Promise<string>
  }
}
if (typeof window !== 'undefined' && !window.__apexBackfillBarcelonaSwap) {
  window.__apexBackfillBarcelonaSwap = backfillBarcelonaSwap
}
