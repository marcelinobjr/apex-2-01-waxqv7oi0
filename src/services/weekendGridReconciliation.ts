/**
 * COMMISSIONER-SWAP-NEXTGP-01 — Reconciliação do grid oficial com os contratos
 * vigentes na MATERIALIZAÇÃO do fim de semana.
 *
 * O officialGrid de um fim de semana é um RETRATO CONGELADO de
 * teams_config_frozen/quali no instante em que foi construído. Quando o
 * Comissário inverte titular/reserva, o hook do servidor (pocketbase/hooks/
 * commissioner_swap.js) já reescreve o grid dos fins de semana futuros; esta
 * reconciliação é a rede de segurança no FRONTEND: ao iniciar (concluir o
 * briefing de) um fim de semana que ainda NÃO teve nenhuma sessão rodada
 * (0 min, 0 km, etapa Grid/SCHEDULED), o grid e as listas dos treinos são
 * alinhados aos contratos driver_contracts ACTIVE vigentes da carreira.
 *
 * REGRA DE OURO (v0.0.826/831 preservada): se QUALQUER sessão já rodou
 * (>0 min, >0 km, stints registrados ou etapa além de Grid/SCHEDULED), NADA é
 * tocado — nunca se mexe em grid que alimentou resultado homologado.
 *
 * SWAP-DEDUP-01: a reconciliação é idempotente e NUNCA adiciona entrada — só
 * substitui identidade de slot existente. Como rede de segurança final, grid e
 * listas de treino passam por `dedupeByDriverId` (uma entrada por piloto).
 */
import pb from '@/lib/pocketbase/client'
import { findCanonicalDriver } from '@/data/game'
import { canonicalDriversRawData } from '@/data/driversData'
import { dedupeByDriverId } from './weekendLineupService'
import type { CareerRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'
import type { WeekendProgressState } from './weekendModel'

/**
 * COMMISSIONER-SWAP-BACKFILL-GAP-01 — Cockpitos VIGENTES da equipe gerenciada.
 *
 * `teams_config_frozen` é um retrato congelado: NÃO acompanha o swap do
 * Comissário. As telas de treino/classificação derivavam os pilotos do time do
 * jogador dessa config, e por isso o CARRO 2 — SETUP continuava mostrando o
 * titular antigo depois do swap. A identidade vigente de cada cockpit vem de
 * `driver_contracts` ACTIVE (PRIMARY_1/PRIMARY_2) da carreira no ano corrente.
 *
 * Sem banco/sem contrato: retorna {} e o chamador mantém o congelado (nunca
 * derruba a tela).
 */
export async function resolveManagedTeamCockpitsFromContracts(
  career: CareerRecord,
): Promise<{ driver1Id?: string; driver2Id?: string }> {
  const vazio: { driver1Id?: string; driver2Id?: string } = {}
  if (!career?.id || !career.managed_team_id) return vazio
  const year = Number((career as unknown as { current_year?: number }).current_year) || 2026
  try {
    const contratos = (await pb.collection('driver_contracts').getFullList({
      filter:
        `career_id = "${career.id}" && contract_status = "ACTIVE" && ` +
        `team_id = "${career.managed_team_id}" && start_season <= ${year} && end_season >= ${year}`,
    })) as unknown as Array<{ role?: string; driver_id?: string; end_season?: number }>
    const porRole = new Map<string, { driverId: string; endSeason: number }>()
    for (const c of contratos) {
      const role = String(c.role || '').toUpperCase()
      if (role !== 'PRIMARY_1' && role !== 'PRIMARY_2') continue
      const anterior = porRole.get(role)
      if (!anterior || Number(c.end_season || 0) >= anterior.endSeason) {
        porRole.set(role, {
          driverId: String(c.driver_id || ''),
          endSeason: Number(c.end_season || 0),
        })
      }
    }
    const p1 = porRole.get('PRIMARY_1')?.driverId
    const p2 = porRole.get('PRIMARY_2')?.driverId
    if (!p1 && !p2) return vazio
    return { driver1Id: p1 || undefined, driver2Id: p2 || undefined }
  } catch {
    return vazio
  }
}

export interface GridReconciliationResult {
  reconciled: boolean
  gridSlotsChanged: number
  practiceEntriesChanged: number
  reason: string
}

const PRACTICE_CODES = ['TL1', 'TL2', 'TL3'] as const

/** Algo já rodou na pista? (tempo, km, stints ou voltas reais registradas) */
function sessaoJaRodou(state: WeekendProgressState): boolean {
  const fp = (state.freePracticeData || {}) as Record<string, any>
  for (const code of PRACTICE_CODES) {
    const s = fp[code]
    if (!s) continue
    if (s.completed) return true
    if (Number(s.timeElapsedMinutes || 0) > 0) return true
    const km = s.sessionMileageKm || {}
    if (Number(km.car1 || 0) > 0 || Number(km.car2 || 0) > 0) return true
    const st = s.stintsHistory || {}
    if (((st.car1 || []).length || 0) > 0 || ((st.car2 || []).length || 0) > 0) return true
    if (
      Array.isArray(s.leaderboard) &&
      s.leaderboard.some(
        (e: any) => Number(e?.lapsCount || 0) > 0 && e?.isSyntheticReference === false,
      )
    ) {
      return true
    }
  }
  return false
}

/**
 * Etapa além do ponto de reconciliação? Grid/SCHEDULED/BRIEFING/TL1 podem,
 * desde que NADA tenha rodado (guarda sessaoJaRodou: 0 min, 0 km, sem stints
 * nem voltas reais — cobre o TL1 com cronômetro parado em 0/60).
 */
function etapaImpede(state: WeekendProgressState): boolean {
  const stage = String(state.currentStage || '').toUpperCase()
  return stage !== 'GRID' && stage !== 'SCHEDULED' && stage !== 'BRIEFING' && stage !== 'TL1'
}

/** Resultados homologados presentes no evento? Nunca tocar. */
function temResultado(event: SeasonEventRecord): boolean {
  const res = (event.results || {}) as Record<string, unknown>
  if (res.homologatedResult || res.homologatedSprintResult) return true
  if (Array.isArray(res.raceResults) && (res.raceResults as unknown[]).length > 0) return true
  return false
}

/**
 * Reconcilia o officialGrid (e os grids de treino ainda não rodados) do evento
 * com os contratos driver_contracts ACTIVE vigentes da carreira. Idempotente:
 * sem divergência, não altera nada. Mutação IN PLACE no state passado — a
 * persistência é responsabilidade do chamador (completeBriefing já persiste).
 */
export async function reconcileWeekendGridWithContracts(
  event: SeasonEventRecord,
  career: CareerRecord,
  state: WeekendProgressState,
): Promise<GridReconciliationResult> {
  const nada = (reason: string): GridReconciliationResult => ({
    reconciled: false,
    gridSlotsChanged: 0,
    practiceEntriesChanged: 0,
    reason,
  })

  const grid = state.officialGrid
  if (!Array.isArray(grid) || grid.length === 0) {
    return nada('sem officialGrid para reconciliar')
  }
  if (etapaImpede(state)) {
    return nada(`etapa ${String(state.currentStage)} — fim de semana já iniciado`)
  }
  if (sessaoJaRodou(state)) {
    return nada('sessão já rodada (min/km/stints) — grid intocado')
  }
  if (temResultado(event)) {
    return nada('evento já possui resultados — intocado')
  }

  const year = Number((career as unknown as { current_year?: number }).current_year) || 2026
  let contratos: Array<{
    team_id: string
    driver_id: string
    role: string
    end_season: number
  }> = []
  try {
    contratos = (await pb.collection('driver_contracts').getFullList({
      filter: `career_id = "${career.id}" && contract_status = "ACTIVE" && start_season <= ${year} && end_season >= ${year}`,
    })) as unknown as typeof contratos
  } catch {
    return nada('contratos indisponíveis — grid mantido')
  }

  // Por equipe: PRIMARY_1 / PRIMARY_2 / RESERVE (contrato com maior end_season vence)
  const porEquipe = new Map<string, Map<string, { driverId: string; endSeason: number }>>()
  for (const c of contratos) {
    const role = String(c.role || '').toUpperCase()
    if (role !== 'PRIMARY_1' && role !== 'PRIMARY_2' && role !== 'RESERVE') continue
    const tid = String(c.team_id || '')
    let m = porEquipe.get(tid)
    if (!m) {
      m = new Map()
      porEquipe.set(tid, m)
    }
    const anterior = m.get(role)
    if (!anterior || Number(c.end_season || 0) >= anterior.endSeason) {
      m.set(role, { driverId: String(c.driver_id || ''), endSeason: Number(c.end_season || 0) })
    }
  }

  const identidade = (driverId: string, fallback?: { driverNumber?: number }) => {
    const canon = findCanonicalDriver(driverId)
    const raw = canonicalDriversRawData.find(
      (r) => r.id === driverId || (canon && r.id === canon.id),
    )
    return {
      driverId,
      driverName: canon?.nome || raw?.name || driverId,
      driverShort: raw?.short || canon?.sigla || driverId.substring(0, 3).toUpperCase(),
      driverNumber: raw?.num ?? canon?.numeroPreferido ?? fallback?.driverNumber,
    }
  }

  // 1) Grid oficial: troca APENAS o slot cujo piloto difere do PRIMARY vigente
  //    daquele cockpit — posições, tempos e o outro carro ficam intactos.
  //    SWAP-DEDUP-01: dedupe por driver_id ANTES e DEPOIS da troca — a config
  //    congelada duplicada (mesma equipe 2x) não pode gerar o mesmo piloto em
  //    duas posições do grid.
  const mapa = new Map<string, string>() // driverId antigo -> novo titular
  const dedupGridAntes = dedupeByDriverId(grid as unknown as Array<{ driverId?: string }>)
  let gridSlotsChanged = 0
  const slotsPre = dedupGridAntes.list.map((slot: any) => {
    const m = porEquipe.get(String(slot?.teamId || ''))
    if (!m) return slot
    const cockpitRole = Number(slot?.carIndex) === 2 ? 'PRIMARY_2' : 'PRIMARY_1'
    const alvo = m.get(cockpitRole)
    if (!alvo || !alvo.driverId || String(slot.driverId) === alvo.driverId) return slot
    mapa.set(String(slot.driverId), alvo.driverId)
    gridSlotsChanged++
    return { ...slot, ...identidade(alvo.driverId, { driverNumber: slot?.driverNumber }) }
  })
  const dedupGridDepois = dedupeByDriverId(slotsPre as Array<{ driverId?: string }>)
  const novoGrid = dedupGridDepois.list
  gridSlotsChanged += dedupGridAntes.removedCount + dedupGridDepois.removedCount
  if (gridSlotsChanged > 0) {
    state.officialGrid = novoGrid as unknown as typeof state.officialGrid
  }

  let practiceEntriesChanged = 0
  if (mapa.size > 0) {
    // 2) Listas de treino ainda não rodadas: mesma troca, pelo mesmo mapa.
    //    Respeita a escalação de reserva no TL1 (RESERVE-TL1-01B1): se há
    //    alocação de reserva selecionada, o leaderboard do TL1 é intocado.
    const fp = (state.freePracticeData || {}) as Record<string, any>
    const tl1Assign = (state as unknown as { tl1ReserveAssignment?: { selected?: boolean } })
      .tl1ReserveAssignment
    for (const code of PRACTICE_CODES) {
      const s = fp[code]
      if (!s || !Array.isArray(s.leaderboard) || s.leaderboard.length === 0) continue
      if (code === 'TL1' && tl1Assign?.selected) {
        // SWAP-DEDUP-01: mesmo com escalação de reserva, o dedupe por piloto
        // é inofensivo ao resultado (só remove entrada duplicada do MESMO
        // piloto, preservando a que tem dados de sessão válidos).
        const d = dedupeByDriverId(s.leaderboard as Array<{ driverId?: string }>)
        if (d.removedCount > 0) {
          s.leaderboard = d.list as never
          practiceEntriesChanged += d.removedCount
        }
        continue
      }
      const lb0 = dedupeByDriverId(s.leaderboard as Array<{ driverId?: string }>)
      if (lb0.removedCount > 0) practiceEntriesChanged += lb0.removedCount
      const lb = lb0.list as any[]
      s.leaderboard = lb.map((e: any) => {
        const direto = mapa.get(String(e?.driverId || ''))
        if (direto) {
          practiceEntriesChanged++
          return { ...e, ...identidade(direto, { driverNumber: e?.driverNumber }) }
        }
        // Grid já correto mas leaderboard defasado: sobrou o RESERVE da equipe
        // (sem alocação de reserva) -> assume o cockpit primário que falta.
        const m = porEquipe.get(String(e?.teamId || ''))
        const reserva = m?.get('RESERVE')
        if (!m || !reserva || String(e?.driverId || '') !== reserva.driverId || e?.isSubstitute) {
          return e
        }
        const p1 = m.get('PRIMARY_1')
        const p2 = m.get('PRIMARY_2')
        if (!p1?.driverId || !p2?.driverId) return e
        const daEquipe = lb.filter((x) => String(x?.teamId || '') === String(e.teamId || ''))
        const presentes = new Set(daEquipe.map((x) => String(x?.driverId || '')))
        if (presentes.has(p1.driverId) && presentes.has(p2.driverId)) return e
        const faltante = presentes.has(p1.driverId) ? p2.driverId : p1.driverId
        practiceEntriesChanged++
        return { ...e, ...identidade(faltante, { driverNumber: e?.driverNumber }) }
      })
      // SWAP-DEDUP-01: pós-troca, garante uma entrada por piloto (a troca não
      // adiciona entradas, mas a lista pré-existente pode já conter duplicata).
      const lb1 = dedupeByDriverId(s.leaderboard as Array<{ driverId?: string }>)
      if (lb1.removedCount > 0) {
        s.leaderboard = lb1.list as never
        practiceEntriesChanged += lb1.removedCount
      }
    }

    // 3) qualifyingResults (derivado do grid) segue o grid reconciliado.
    const res = (event.results || {}) as Record<string, unknown>
    if (Array.isArray(res.qualifyingResults)) {
      res.qualifyingResults = (res.qualifyingResults as any[]).map((q) => {
        const alvo = mapa.get(String(q?.driverId || ''))
        return alvo ? { ...q, ...identidade(alvo, { driverNumber: q?.driverNumber }) } : q
      })
      event.results = res as never
    }
  }

  return {
    reconciled: gridSlotsChanged > 0 || practiceEntriesChanged > 0,
    gridSlotsChanged,
    practiceEntriesChanged,
    reason:
      gridSlotsChanged > 0 || practiceEntriesChanged > 0
        ? 'grid reconciliado com os contratos vigentes'
        : 'grid já conforme os contratos vigentes',
  }
}
