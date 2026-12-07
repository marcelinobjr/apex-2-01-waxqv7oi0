/**
 * JEDDAH-RACE-RECOVERY — recuperação da homologação de um GP concluído cujo
 * fechamento não consolidou.
 *
 * PROBLEMA (demonstrado):
 *   10/11 10:10:20 o jogador concluiu a corrida de Jeddah (round 5). O estado
 *   interativo foi gravado (isFinished=true, 50/50 voltas, 22 pilotos), mas a
 *   cadeia de homologação não rodou: status continua SCHEDULED, sem raceResults
 *   nem homologatedResult. Ao recarregar, o hub manda o jogador para o TL1.
 *
 * REGRA DE OURO DESTA RECUPERAÇÃO:
 *   - NÃO re-simula nada.
 *   - NÃO duplica pontos, desgaste ou recibos (usa idempotency keys canônicos,
 *     os MESMOS que o fluxo normal usaria — se já existirem, o passo é pulado).
 *   - NÃO altera regras esportivas: usa homologateOfficialResult, o serviço
 *     canônico do jogo, sem override de pontuação.
 *
 * Uso (frontend, sessão do próprio jogador):
 *   import { recoverUnconsolidatedRace } from '@/services/raceRecoveryService'
 *   const r = await recoverUnconsolidatedRace('z3dush598d2ooix')
 *
 * O serviço é idempotente: rodar duas vezes não aplica nada duas vezes.
 */

import pb from '@/lib/pocketbase/client'
import type { SeasonEventRecord, SeasonRecord } from './teamManagement'
import type { CareerRecord, CareerReceiptRecord } from './career'
import { homologateOfficialResult } from './resultAuthorityService'
import { isEngineCriticallyBroken } from '@/config/engineConditionConfig'
import { rebuildSeasonStandingsFromOfficialResults } from './seasonStandingsAccumulator'
import { weekendStateService } from './weekendStateService'

/**
 * WEK-CIRCUIT-LOOKUP-01: o campo circuit_id do evento guarda o ID de negócio
 * do circuito (ex.: "CIR-0017"), NUNCA o id interno do registro PocketBase.
 * Buscar com getOne(circuit_id) dá 404 (GET circuits/records/CIR-0017) e
 * derruba o carregamento do fim de semana. A busca canônica é sempre por
 * FILTRO circuit_id, com fallback tolerante (null) se não encontrar.
 */
export async function fetchCircuitByBusinessId(
  circuitId: string | undefined | null,
): Promise<Record<string, unknown> | null> {
  if (!circuitId) return null
  try {
    return await pb
      .collection('circuits')
      .getFirstListItem<Record<string, unknown>>(`circuit_id = "${circuitId}"`)
  } catch {
    return null
  }
}

export interface RecoverableRaceDiagnosis {
  eventId: string
  round: number
  trackName: string
  status: string
  isFinished: boolean
  currentSimulatedLap: number
  totalLaps: number
  totalDrivers: number
  hasRaceResults: boolean
  hasHomologatedResult: boolean
  canRecover: boolean
  reason: string
}

interface RawRaceOrder {
  driverId: string
  position: number
  status: string
  lapsCompleted: number
  totalAccumulatedTimeS: number
  gapToLeaderS: number
  /** Volta do abandono (PU-WEAR-BREAK-02: preenchida na conversão em DNF). */
  dnfLap?: number
}

/** Lê o estado persistido e diz se há corrida concluída esperando homologação. */
export function diagnoseUnconsolidatedRace(event: SeasonEventRecord): RecoverableRaceDiagnosis {
  const results = (event.results || {}) as Record<string, unknown>
  const inter = results.interactiveSessionState as Record<string, unknown> | undefined
  const hasRaceResults = Boolean(results.raceResults)
  const hasHomologatedResult = Boolean(results.homologatedResult)

  if (!inter) {
    return {
      eventId: event.id,
      round: event.round,
      trackName: event.track_name,
      status: event.status,
      isFinished: false,
      currentSimulatedLap: 0,
      totalLaps: 0,
      totalDrivers: 0,
      hasRaceResults,
      hasHomologatedResult,
      canRecover: false,
      reason: 'O evento não possui estado interativo de corrida persistido.',
    }
  }

  const isFinished = Boolean(inter.isFinished)
  const lap = Number(inter.currentSimulatedLap) || 0
  const totalLaps = Number(inter.totalLaps) || 0
  const drivers = Array.isArray(inter.drivers) ? inter.drivers.length : 0

  if (hasHomologatedResult && hasRaceResults) {
    return {
      eventId: event.id,
      round: event.round,
      trackName: event.track_name,
      status: event.status,
      isFinished,
      currentSimulatedLap: lap,
      totalLaps,
      totalDrivers: drivers,
      hasRaceResults,
      hasHomologatedResult,
      canRecover: false,
      reason: 'O resultado já está homologado. Nada a recuperar.',
    }
  }

  if (!isFinished || lap < totalLaps) {
    return {
      eventId: event.id,
      round: event.round,
      trackName: event.track_name,
      status: event.status,
      isFinished,
      currentSimulatedLap: lap,
      totalLaps,
      totalDrivers: drivers,
      hasRaceResults,
      hasHomologatedResult,
      canRecover: false,
      reason: `A corrida não está concluída (${lap}/${totalLaps} voltas).`,
    }
  }

  return {
    eventId: event.id,
    round: event.round,
    trackName: event.track_name,
    status: event.status,
    isFinished,
    currentSimulatedLap: lap,
    totalLaps,
    totalDrivers: drivers,
    hasRaceResults,
    hasHomologatedResult,
    canRecover: true,
    reason:
      'Corrida concluída e estado preservado, mas a homologação não consolidou. Recuperável sem re-simular.',
  }
}

/** Extrai a ordem final (última volta classificada) do estado persistido. */
function extractFinalOrder(inter: Record<string, unknown>): RawRaceOrder[] {
  const hist = inter.lapClassificationHistory
  if (!Array.isArray(hist) || hist.length === 0) return []
  const ultima = hist[hist.length - 1] as Record<string, unknown>
  const ordem = (ultima.order || ultima.classification || ultima.standings || []) as Array<
    Record<string, unknown>
  >
  const out: RawRaceOrder[] = []
  for (const item of ordem) {
    out.push({
      driverId: String(item.driverId || ''),
      position: Number(item.position) || 0,
      status: String(item.status || 'FINISHED'),
      lapsCompleted: Number(item.lapsCompleted) || 0,
      totalAccumulatedTimeS: Number(item.totalAccumulatedTimeS) || 0,
      gapToLeaderS: Number(item.gapToLeaderS) || 0,
    })
  }
  out.sort((a, b) => a.position - b.position)
  return out
}

export interface RecoveryResult {
  success: boolean
  alreadyDone: boolean
  steps: string[]
  winner?: string
  positions?: number
  pointsAwarded?: number
  wearApplied?: number
  message: string
}

/**
 * Executa a recuperação. Idempotente: cada etapa usa chave canônica e verifica
 * se já foi executada antes de aplicar.
 */
export async function recoverUnconsolidatedRace(eventId: string): Promise<RecoveryResult> {
  const steps: string[] = []

  const event = await pb.collection('season_events').getOne<SeasonEventRecord>(eventId)
  const diag = diagnoseUnconsolidatedRace(event)
  if (!diag.canRecover) {
    return {
      success: false,
      alreadyDone: diag.hasHomologatedResult && diag.hasRaceResults,
      steps,
      message: diag.reason,
    }
  }

  const results = (event.results || {}) as Record<string, unknown>
  const inter = results.interactiveSessionState as Record<string, unknown>
  const careerId = event.career_id
  const career = await pb.collection('careers').getOne<CareerRecord>(careerId)
  const season = await pb.collection('seasons').getOne<SeasonRecord>(event.season_id)

  // ---------- 1. Ordem final a partir do estado persistido ----------
  const ordemFinal = extractFinalOrder(inter)
  if (ordemFinal.length === 0) {
    throw new Error('Estado preservado não contém ordem final de corrida. Recuperação abortada.')
  }
  steps.push(`ordem final lida do estado: ${ordemFinal.length} pilotos`)

  // Mapa driverId -> dados de exibição (nome/equipe), tirado do próprio estado
  const mapa: Record<string, Record<string, unknown>> = {}
  if (Array.isArray(inter.drivers)) {
    for (const d of inter.drivers as Array<Record<string, unknown>>) {
      if (d && d.driverId) mapa[String(d.driverId)] = d
    }
  }

  const fastestLapState = inter.fastestLap as Record<string, unknown> | undefined

  // ---------- 1b. PU esgotada: abandono ANTES da homologação ----------
  // PU-WEAR-BREAK-02 (07/12/2026) — CORREÇÃO DE ORDEM.
  //
  // O desgaste é aplicado no passo 3, DEPOIS da homologação (passo 2). Se o
  // cruzamento do limiar crítico fosse convertido em abandono só lá, a
  // classificação e os pontos já estariam calculados COM o piloto na prova —
  // e o resultado oficial ficaria errado (pontuação de quem abandonou).
  //
  // Por isso a decisão acontece AQUI, no passo 1, antes de homologar:
  //   - a PU instalada que está em condição <= criticalThresholdPct
  //     (engineConditionConfig, o MESMO limiar dos dois motores) caracteriza
  //     abandono naquela corrida;
  //   - o piloto do cockpit correspondente entra na homologação como
  //     DNF_MECHANICAL, com a distância REAL que percorreu (lapsCompleted);
  //   - a peça é inutilizada: condição 0, status RETIRED e fora do carro,
  //     sem conserto (decisão do dono). Ao ficar `is_installed = false` e
  //     RETIRED, o PowerUnitsPanel passa a exibi-la como "Aposentado" — antes
  //     o `if (isInstalled)` mascarava o estado.
  // Um recibo registra a inutilização para auditoria (idempotente por peça).
  const puEsgotadaPorDriver = new Map<string, { componentId: string; antes: number }>()
  try {
    const enginesInstalados = await pb.collection('car_components').getFullList({
      filter:
        `career_id = "${careerId}" && is_installed = true && component_type = "engine"` +
        (Number(season.year) > 0 ? ` && season_year = ${Number(season.year)}` : '') +
        (career.managed_team_id ? ` && team_id = "${String(career.managed_team_id)}"` : ''),
    })

    if (enginesInstalados.length > 0) {
      const resultadosCorrida = ((inter.drivers || []) as Array<Record<string, unknown>>) || []

      for (const eng of enginesInstalados as Array<Record<string, unknown>>) {
        const compId = String(eng.id)
        const condicao = Number(eng.condition_pct)
        if (!Number.isFinite(condicao)) continue
        if (!isEngineCriticallyBroken(condicao)) continue

        // Dono do cockpit: o piloto do MESMO car_index no estado da corrida.
        const cockpitDoCarro = Number(eng.car_index) === 2 ? 2 : 1
        const doTime = resultadosCorrida.filter(
          (d) => String(d.teamId || '') === String(eng.team_id || ''),
        )
        const porCarro = doTime.find((d) => Number(d.carIndex) === cockpitDoCarro)
        const driverId = String(porCarro?.driverId || '') || String(eng.driver_id || '') || ''

        if (driverId) puEsgotadaPorDriver.set(driverId, { componentId: compId, antes: condicao })

        // Inutiliza: zerada, aposentada e fora do carro — sem conserto.
        await pb.collection('car_components').update(compId, {
          condition_pct: 0,
          status: 'RETIRED',
          is_installed: false,
        })

        const chaveRecibo = `PU_BROKEN_RETIRED_${careerId}_${compId}`
        const jaTem = await pb
          .collection('career_receipts')
          .getFirstListItem<CareerReceiptRecord>(`idempotency_key = "${chaveRecibo}"`)
          .catch(() => null)
        if (!jaTem) {
          await pb.collection('career_receipts').create({
            career_id: careerId,
            user_id: pb.authStore.record?.id || '',
            action_type: 'COMPONENT_REPAIR_BLOCKED',
            idempotency_key: chaveRecibo,
            payload: {
              componentId: compId,
              componentType: 'engine',
              physicalSerial: String(eng.physical_serial || ''),
              eventId,
              conditionBefore: condicao,
              conditionAfter: 0,
              retiredPermanently: true,
              reason: 'Condição atingiu o limiar crítico (<= 2%) — peça esgotada e sem conserto.',
            },
            status: 'EXECUTED',
          })
        }
        steps.push(
          `PU ${String(eng.physical_serial || compId)} estava em ${condicao}% — ` +
            'inutilizada e retirada do carro (sem conserto).',
        )
      }

      if (puEsgotadaPorDriver.size > 0) {
        // Converte o piloto em abandono ANTES de homologar.
        for (const entry of ordemFinal) {
          const alvo = puEsgotadaPorDriver.get(entry.driverId)
          if (!alvo) continue
          const voltasReais = Number(entry.lapsCompleted) || 0
          const voltaAbandono = voltasReais > 0 ? voltasReais : 1
          entry.status = 'DNF_MECHANICAL'
          entry.dnfLap = voltaAbandono
          steps.push(
            `piloto ${entry.driverId}: convertido em DNF_MECHANICAL na volta ${voltaAbandono} ` +
              '(unidade de potência esgotada).',
          )
        }
      }
    }
  } catch (errPu) {
    // Falha aqui NÃO pode derrubar a recuperação: sem a conversão, o
    // comportamento volta a ser o anterior (peça zerada sem abandono).
    steps.push(`aviso: verificação de PU esgotada não aplicada (${String(errPu)})`)
  }

  // ---------- 2. Homologação canônica (mesma função do fluxo normal) ----------
  const existingHomologated = (results.homologatedResult as Record<string, unknown>) || null
  const { homologatedResult } = homologateOfficialResult({
    careerId,
    eventId,
    seasonId: event.season_id,
    round: event.round,
    sessionType: 'RACE',
    circuitId: event.circuit_id,
    trackName: event.track_name,
    totalLaps: diag.totalLaps,
    rawEntries: ordemFinal.map((r) => {
      const info = mapa[r.driverId] || {}
      return {
        driverId: r.driverId,
        driverName: String(info.driverName || info.name || r.driverId),
        driverShort: String(info.driverShort || ''),
        teamId: String(info.teamId || ''),
        teamName: String(info.teamName || ''),
        teamCode: String(info.teamCode || ''),
        teamColor: String(info.teamColor || ''),
        isPlayerTeam: Boolean(info.isPlayerTeam),
        totalTimeS: r.totalAccumulatedTimeS,
        status: (r.status === 'FINISHED'
          ? 'FINISHED'
          : r.status.startsWith('DNF')
            ? r.status
            : 'DNS') as 'FINISHED' | 'DNF_MECHANICAL' | 'DNF_COLLISION' | 'DNS',
        lapsCompleted: r.lapsCompleted,
        // PU-WEAR-BREAK-02: a volta do abandono convertido precisa chegar à
        // homologação, senão o DNF fica sem volta e a ordem de chegada dos
        // abandonados se perde.
        ...(r.dnfLap ? { dnfLap: r.dnfLap } : {}),
        fastestLapS: Number(info.fastestLapS) || undefined,
        pitStopsCount: Number(info.pitStopsCount) || 0,
      }
    }),
    fastestLap: fastestLapState
      ? {
          driverId: String(fastestLapState.driverId || ''),
          driverName: String(fastestLapState.driverName || ''),
          teamName: String(fastestLapState.teamName || ''),
          lap: Number(fastestLapState.lap) || 0,
          timeS: Number(fastestLapState.timeS) || 0,
        }
      : undefined,
    existingResult: existingHomologated as never,
  })
  steps.push(`homologação calculada: vencedor ${homologatedResult.winnerDriverId}`)

  const officialClassification = homologatedResult.classification
  const pointsDistributed = homologatedResult.pointsDistributed
  const podiumDriverIds = homologatedResult.podiumDriverIds
  const winnerItem = officialClassification[0]
  const fastestLapDriverId = homologatedResult.fastestLap?.driverId || ''

  // ---------- 3. Desgaste da corrida (idempotente por recibo) ----------
  // O fluxo normal grava recibos COMPONENT_USAGE_RECORDED / AERO_ / ENGINE_ com
  // chave própria por evento. Aqui checamos se já existem para não duplicar.
  let wearApplied = 0
  try {
    const jaAplicado = await pb
      .collection('career_receipts')
      .getList<CareerReceiptRecord>(1, 1, {
        filter: `career_id = "${careerId}" && action_type = "RACE_COMPLETED" && idempotency_key ~ "${eventId}"`,
      })
      .catch(() => null)

    const receiptKey = `RACE_COMPLETED_${careerId}_${eventId}`
    const existente = await pb
      .collection('career_receipts')
      .getFirstListItem<CareerReceiptRecord>(`idempotency_key = "${receiptKey}"`)
      .catch(() => null)

    if (!existente && !(jaAplicado && jaAplicado.totalItems > 0)) {
      // Reutiliza o caminho canônico de desgaste do próprio serviço de fim de semana,
      // que já aplica recibos idempotentes por componente.
      // WEK-CIRCUIT-LOOKUP-01: circuit_id é ID de negócio (CIR-XXXX) — buscar por filtro.
      // (O 404 anterior não derrubava mais o load, mas gastava km padrão 5.2 e voltas
      // do diagnóstico em vez dos valores reais do circuito.)
      const circuitObj = await fetchCircuitByBusinessId(event.circuit_id)
      if (!circuitObj) {
        steps.push(
          `aviso: circuito ${event.circuit_id || '(vazio)'} não encontrado — desgaste usa km/voltas padrão`,
        )
      }
      const lapKm = Number((circuitObj as Record<string, unknown> | null)?.extensaoKm) || 5.2
      const voltas =
        Number((circuitObj as Record<string, unknown> | null)?.voltas) || diag.totalLaps

      // PU-WEAR-SCOPE-01: o filtro precisa fechar o ESCOPO da corrida, não só
      // a carreira. Sem temporada e equipe, peças marcadas is_installed de
      // temporadas anteriores recebiam o desgaste desta prova.
      const wearSeasonYear = Number(season.year) || 0
      const wearTeamId = String(career.managed_team_id || '')
      const scopeParts = [`career_id = "${careerId}"`, 'is_installed = true']
      if (wearSeasonYear > 0) scopeParts.push(`season_year = ${wearSeasonYear}`)
      if (wearTeamId) scopeParts.push(`team_id = "${wearTeamId}"`)

      const comps = await pb.collection('car_components').getFullList({
        filter: scopeParts.join(' && '),
      })

      for (const comp of comps as Array<Record<string, unknown>>) {
        const compId = String(comp.id)
        const driverId = String(comp.driver_id || '')
        const res = officialClassification.find((r) => r.driverId === driverId)
        const tipo = String(comp.component_type || '')
        const key = `RACE_WEAR_${careerId}_${eventId}_${compId}`

        const jaTem = await pb
          .collection('career_receipts')
          .getFirstListItem<CareerReceiptRecord>(`idempotency_key = "${key}"`)
          .catch(() => null)
        if (jaTem) continue

        let voltasFeitas = voltas
        if (res) {
          if (res.status === 'DNS') voltasFeitas = 0
          else if (String(res.status).startsWith('DNF')) voltasFeitas = Number(res.dnfLap) || 0
        }
        const kmEfetivos = Math.round(voltasFeitas * lapKm * 10) / 10
        if (kmEfetivos <= 0) continue

        const ratio = Math.min(1, voltasFeitas / voltas)
        const fullWear = tipo === 'brakes' ? 9 : tipo === 'floor' || tipo === 'diffuser' ? 9 : 6
        const wear = Math.max(1, Math.round(fullWear * ratio))
        const antes = Number(comp.condition_pct) || 100
        const depois = Math.max(0, antes - wear)
        const kmAntes = Number(comp.mileage_km) || 0

        // PU-WEAR-BREAK-01 (07/12/2026) — o desgaste pós-corrida cruza o limiar
        // crítico (<= 2%, engineConditionConfig.criticalThresholdPct) e este
        // caminho não reavaliava a quebra: a peça era gravada em 0% em
        // silêncio. O motor checa DURANTE a prova (raceEngine:852 e
        // raceInteractiveEngine:2591, inclusive "já começou abaixo de 2%");
        // este caminho escreve DEPOIS — era o ponto cego.
        //
        // O QUE NÃO FAZEMOS AQUI (e por quê):
        // - Não reescrevemos o resultado da corrida. Homologação, pontos e
        //   classificação já foram calculados acima; converter em DNF agora
        //   mudaria resultado oficial de prova já disputada.
        // - Não marcamos `status: 'RETIRED'` com a peça INSTALADA. Seria
        //   inócuo e ainda mascararia o estado: no PowerUnitsPanel o
        //   `if (isInstalled)` vence e o registro continuaria exibido como
        //   "INSTALADO NO CARRO #N", escondendo a aposentadoria.
        //
        // O que garante o bloqueio é o que JÁ existe e agora fica registrado:
        // condição 0% torna a PU inoperante no painel (`isZeroCondition`) e o
        // motor a abandona na primeira volta do próximo fim de semana. A
        // marcação explícita no recibo é o rastro auditável que faltava.
        const cruzouLimiarCritico =
          comp.component_type === 'engine' && isEngineCriticallyBroken(depois)

        await pb.collection('car_components').update(compId, {
          condition_pct: depois,
          mileage_km: Math.round((kmAntes + kmEfetivos) * 10) / 10,
        })

        await pb.collection('career_receipts').create({
          career_id: careerId,
          user_id: pb.authStore.record?.id || '',
          action_type: 'COMPONENT_USAGE_RECORDED',
          idempotency_key: key,
          payload: {
            componentId: compId,
            componentType: tipo,
            sessionType: 'RACE',
            eventId,
            distanceKm: kmEfetivos,
            wearDelta: wear,
            conditionBefore: antes,
            conditionAfter: depois,
            recovery: true,
            ...(cruzouLimiarCritico ? { criticalThresholdCrossed: true } : {}),
          },
          status: 'EXECUTED',
        })
        wearApplied++
      }
      steps.push(`desgaste da corrida aplicado em ${wearApplied} peças (idempotente)`)
    } else {
      steps.push('desgaste da corrida já estava aplicado — não repetido')
    }
  } catch (errWear) {
    steps.push(`aviso: desgaste não aplicado (${String(errWear)})`)
  }

  // ---------- 4. Gravar resultado + virar status (o conserto do bug) ----------
  const currentResults = (event.results || {}) as Record<string, unknown>
  await pb.collection('season_events').update(eventId, {
    status: 'COMPLETED',
    results: {
      ...currentResults,
      raceWinnerDriverId: winnerItem?.driverId || '',
      fastestLapDriverId,
      podiumDriverIds,
      pointsDistributed,
      raceResults: officialClassification.map((r) => ({
        position: r.position,
        driverId: r.driverId,
        driverName: r.driverName,
        teamName: r.teamName,
        totalTimeS: r.totalTimeS,
        gapToWinnerS: r.gapToWinnerS,
        status: r.status,
        classificationStatus: r.classificationStatus,
        classified: r.classified,
        points: r.points,
        pitStopsCount: r.pitStopsCount ?? 0,
      })),
      fastestLapDetails: homologatedResult.fastestLap,
      homologatedResult,
      // O estado interativo já foi consolidado: a corrida terminou.
      // Limpá-lo evita ficar reabrindo a sessão (o fluxo normal também limpa).
      interactiveSessionState: null,
    },
  })
  steps.push('evento marcado COMPLETED com raceResults e homologatedResult')

  // ---------- 5. Standings canônicos ----------
  let updatedSeason: SeasonRecord | null = null
  try {
    const rebuilt = await rebuildSeasonStandingsFromOfficialResults(careerId, season, {
      trustedEventIds: [eventId],
    })
    const nextRound = season.current_round + 1
    updatedSeason = await pb.collection('seasons').update<SeasonRecord>(season.id, {
      current_round: Math.min(nextRound, season.total_rounds),
      status: nextRound > season.total_rounds ? 'COMPLETED' : 'IN_PROGRESS',
      drivers_standings: rebuilt.driversStandings,
      constructors_standings: rebuilt.constructorsStandings,
    })
    steps.push('classificação do campeonato reconstruída a partir dos resultados oficiais')
  } catch (errStandings) {
    steps.push(`aviso: standings não reconstruídos (${String(errStandings)})`)
  }

  // ---------- 6. Recibo oficial de conclusão ----------
  const receiptKey = `RACE_COMPLETED_${careerId}_${eventId}`
  const jaExiste = await pb
    .collection('career_receipts')
    .getFirstListItem<CareerReceiptRecord>(`idempotency_key = "${receiptKey}"`)
    .catch(() => null)
  if (!jaExiste) {
    await pb.collection('career_receipts').create({
      career_id: careerId,
      user_id: pb.authStore.record?.id || '',
      action_type: 'RACE_COMPLETED',
      idempotency_key: receiptKey,
      payload: {
        round: event.round,
        eventId,
        winner: winnerItem?.driverId,
        recovered: true,
        recoveredAt: new Date().toISOString(),
        reason: 'Fechamento não consolidou; recuperado do estado persistido sem re-simular.',
      },
      status: 'EXECUTED',
    })
    steps.push('recibo RACE_COMPLETED gravado')
  }

  // Mantém o estado de fim de semana coerente
  try {
    void weekendStateService
  } catch {
    /* opcional */
  }

  return {
    success: true,
    alreadyDone: false,
    steps,
    winner: winnerItem?.driverName || winnerItem?.driverId,
    positions: officialClassification.length,
    pointsAwarded: Object.values(pointsDistributed).reduce((a, b) => a + b, 0),
    wearApplied,
    message: `GP de ${event.track_name} recuperado e homologado: ${officialClassification.length} pilotos classificados.`,
  }
}

// ============================================================================
// RACE-HOMOLOG-RECOVERY-01 (Sprint) — mesmo mecanismo para o sprintInteractiveState.
//
// A conclusão da Sprint grava o checkpoint final em results.sprintInteractiveState
// e, na sequência, completeSprintRace() homologa (homologateOfficialResult com
// sessionType 'SPRINT'), pontua, desgasta e limpa o checkpoint. Se essa cadeia
// falhar no meio, o evento fica com a Sprint concluída no estado persistido e
// SEM homologatedSprintResult — exatamente o espelho do bug do GP.
//
// Regras de ouro (idênticas à recuperação do GP):
//   - NÃO re-simula nada: a ordem final vem de lapClassificationHistory.
//   - NÃO duplica pontos/desgaste: reusa as MESMAS chaves de recibo canônicas do
//     fluxo normal (ENGINE_USAGE_/AERO_USAGE_/GENERIC_USAGE_ ..._SPRINT_...),
//     checando existência antes de aplicar.
//   - NÃO altera regras esportivas: usa homologateOfficialResult (SPRINT) sem
//     inventar pontuação — só repassa a distribuição calculada pelo motor, se
//     preservada no estado.
//   - O status do evento NÃO muda para COMPLETED aqui: a Sprint não encerra o
//     fim de semana (o GP segue). Apenas consolida o resultado da Sprint.
// ============================================================================

function mapInteractiveStatus(
  status: string,
): 'FINISHED' | 'DNF_MECHANICAL' | 'DNF_COLLISION' | 'DNS' {
  if (status === 'FINISHED') return 'FINISHED'
  if (status.startsWith('DNF')) return status as 'DNF_MECHANICAL' | 'DNF_COLLISION'
  return 'DNS'
}

export interface RecoverableSprintDiagnosis {
  eventId: string
  round: number
  trackName: string
  status: string
  isFinished: boolean
  currentSimulatedLap: number
  totalLaps: number
  totalDrivers: number
  hasSprintResult: boolean
  hasHomologatedSprintResult: boolean
  pointsAlreadyAwarded: boolean
  canRecover: boolean
  reason: string
}

/** Lê o estado persistido da Sprint e diz se há Sprint concluída esperando homologação. */
export function diagnoseUnconsolidatedSprint(event: SeasonEventRecord): RecoverableSprintDiagnosis {
  const results = (event.results || {}) as Record<string, unknown>
  const inter = results.sprintInteractiveState as Record<string, unknown> | undefined
  const hasSprintResult = Boolean(results.sprintResult)
  const hasHomologatedSprintResult = Boolean(results.homologatedSprintResult)
  const pointsAlreadyAwarded = Boolean(results.sprintPointsAwarded)

  const base = {
    eventId: event.id,
    round: event.round,
    trackName: event.track_name,
    status: event.status,
    hasSprintResult,
    hasHomologatedSprintResult,
    pointsAlreadyAwarded,
  }

  if (!inter) {
    return {
      ...base,
      isFinished: false,
      currentSimulatedLap: 0,
      totalLaps: 0,
      totalDrivers: 0,
      canRecover: false,
      reason: 'O evento não possui estado interativo de Sprint persistido.',
    }
  }

  const isFinished = Boolean(inter.isFinished)
  const lap = Number(inter.currentSimulatedLap) || 0
  const totalLaps = Number(inter.totalLaps) || 0
  const drivers = Array.isArray(inter.drivers) ? inter.drivers.length : 0

  if (hasHomologatedSprintResult) {
    return {
      ...base,
      isFinished,
      currentSimulatedLap: lap,
      totalLaps,
      totalDrivers: drivers,
      canRecover: false,
      reason: 'O resultado da Sprint já está homologado. Nada a recuperar.',
    }
  }

  if (!isFinished || (totalLaps > 0 && lap < totalLaps)) {
    return {
      ...base,
      isFinished,
      currentSimulatedLap: lap,
      totalLaps,
      totalDrivers: drivers,
      canRecover: false,
      reason: `A Sprint não está concluída (${lap}/${totalLaps} voltas).`,
    }
  }

  return {
    ...base,
    isFinished,
    currentSimulatedLap: lap,
    totalLaps,
    totalDrivers: drivers,
    canRecover: true,
    reason:
      'Sprint concluída e estado preservado, mas a homologação não consolidou. Recuperável sem re-simular.',
  }
}

/**
 * Recupera a homologação da Sprint a partir do sprintInteractiveState persistido.
 * Idempotente: cada etapa usa a chave canônica do fluxo normal e verifica se já
 * foi executada antes de aplicar.
 */
export async function recoverUnconsolidatedSprint(eventId: string): Promise<RecoveryResult> {
  const steps: string[] = []

  const event = await pb.collection('season_events').getOne<SeasonEventRecord>(eventId)
  const diag = diagnoseUnconsolidatedSprint(event)
  if (!diag.canRecover) {
    return {
      success: false,
      alreadyDone: diag.hasHomologatedSprintResult,
      steps,
      message: diag.reason,
    }
  }

  const results = (event.results || {}) as Record<string, unknown>
  const inter = results.sprintInteractiveState as Record<string, unknown>
  const careerId = event.career_id
  const career = await pb.collection('careers').getOne<CareerRecord>(careerId)
  const season = await pb.collection('seasons').getOne<SeasonRecord>(event.season_id)

  // ---------- 1. Ordem final a partir do estado persistido ----------
  const ordemFinal = extractFinalOrder(inter)
  if (ordemFinal.length === 0) {
    throw new Error('Estado preservado não contém ordem final da Sprint. Recuperação abortada.')
  }
  steps.push(`ordem final da Sprint lida do estado: ${ordemFinal.length} pilotos`)

  const mapa: Record<string, Record<string, unknown>> = {}
  if (Array.isArray(inter.drivers)) {
    for (const d of inter.drivers as Array<Record<string, unknown>>) {
      if (d && d.driverId) mapa[String(d.driverId)] = d
    }
  }

  const fastestLapState = inter.fastestLap as Record<string, unknown> | undefined

  // ---------- 2. Homologação canônica (mesma função do fluxo normal, sessionType SPRINT) ----------
  const existingHomologated = (results.homologatedSprintResult as Record<string, unknown>) || null
  const rawSprintPoints = inter.pointsDistributed as Record<string, number> | undefined
  const sprintPointsFromState =
    rawSprintPoints &&
    typeof rawSprintPoints === 'object' &&
    Object.keys(rawSprintPoints).length > 0
      ? rawSprintPoints
      : undefined

  const { homologatedResult } = homologateOfficialResult({
    careerId,
    eventId,
    seasonId: event.season_id,
    round: event.round,
    sessionType: 'SPRINT',
    circuitId: event.circuit_id,
    trackName: event.track_name,
    totalLaps: diag.totalLaps,
    rawEntries: ordemFinal.map((r) => {
      const info = mapa[r.driverId] || {}
      return {
        driverId: r.driverId,
        driverName: String(info.driverName || info.name || r.driverId),
        driverShort: String(info.driverShort || ''),
        teamId: String(info.teamId || ''),
        teamName: String(info.teamName || ''),
        teamCode: String(info.teamCode || ''),
        teamColor: String(info.teamColor || ''),
        isPlayerTeam: Boolean(info.isPlayerTeam),
        totalTimeS: r.totalAccumulatedTimeS,
        status: mapInteractiveStatus(r.status),
        lapsCompleted: r.lapsCompleted,
        fastestLapS: Number(info.fastestLapS) || undefined,
        pitStopsCount: Number(info.pitStopsCount) || 0,
      }
    }),
    fastestLap: fastestLapState
      ? {
          driverId: String(fastestLapState.driverId || ''),
          driverName: String(fastestLapState.driverName || ''),
          teamName: String(fastestLapState.teamName || ''),
          lap: Number(fastestLapState.lap) || 0,
          timeS: Number(fastestLapState.timeS) || 0,
        }
      : undefined,
    existingResult: existingHomologated as never,
    overridePointsDistributed: sprintPointsFromState,
  })
  steps.push(`homologação da Sprint calculada: vencedor ${homologatedResult.winnerDriverId}`)

  const officialSprintClassification = homologatedResult.classification
  const officialSprintPoints = homologatedResult.pointsDistributed
  const winnerItem = officialSprintClassification[0]

  // ---------- 3. Consolidar o resultado da Sprint no evento (sem mudar status) ----------
  const currentResults = (event.results || {}) as Record<string, unknown>
  await pb.collection('season_events').update(eventId, {
    results: {
      ...currentResults,
      sprintResult: {
        results: officialSprintClassification.map((r) => ({
          position: r.position,
          driverId: r.driverId,
          driverName: r.driverName,
          teamName: r.teamName,
          teamColor: r.teamColor,
          isPlayerTeam: r.isPlayerTeam,
          totalTimeS: r.totalTimeS,
          gapToWinnerS: r.gapToWinnerS,
          status: r.status,
          classificationStatus: r.classificationStatus,
          classified: r.classified,
          points: r.points,
        })),
        fastestLap: homologatedResult.fastestLap,
        pointsDistributed: officialSprintPoints,
      },
      homologatedSprintResult: homologatedResult,
      sprintPointsAwarded: true,
      // O checkpoint da Sprint já foi consolidado: limpar evita reabrir a sessão
      // (o fluxo normal também limpa — BUG-RACE-SESSION-CONTAMINATION-01).
      sprintInteractiveState: null,
    },
  })
  steps.push('resultado da Sprint gravado com homologatedSprintResult e sprintPointsAwarded')

  // ---------- 4. Standings canônicos (rebuild idempotente a partir dos resultados oficiais) ----------
  try {
    const rebuilt = await rebuildSeasonStandingsFromOfficialResults(careerId, season, {
      trustedEventIds: [eventId],
    })
    await pb.collection('seasons').update(season.id, {
      drivers_standings: rebuilt.driversStandings,
      constructors_standings: rebuilt.constructorsStandings,
    })
    steps.push('classificação do campeonato reconstruída incorporando a Sprint oficial')
  } catch (errStandings) {
    steps.push(`aviso: standings não reconstruídos (${String(errStandings)})`)
  }

  // ---------- 5. Desgaste da Sprint (idempotente pelas MESMAS chaves do fluxo normal) ----------
  let wearApplied = 0
  try {
    const { teamManagementService } = await import('./teamManagement')
    // WEK-CIRCUIT-LOOKUP-01: circuit_id é ID de negócio (CIR-XXXX) — buscar por filtro.
    const circuitObj = await fetchCircuitByBusinessId(event.circuit_id)
    if (!circuitObj) {
      steps.push(
        `aviso: circuito ${event.circuit_id || '(vazio)'} não encontrado — desgaste da Sprint usa km padrão`,
      )
    }
    const lapKm = Number((circuitObj as Record<string, unknown> | null)?.extensaoKm) || 5.2
    const sprintLaps = diag.totalLaps || 1
    const nominalSprintKm = Math.round(lapKm * sprintLaps)

    const comps = await pb
      .collection('car_components')
      .getFullList({ filter: `career_id = "${careerId}" && is_installed = true` })

    for (const comp of comps as Array<Record<string, unknown>>) {
      const compId = String(comp.id)
      const driverId = String(comp.driver_id || '')
      const res = ordemFinal.find((r) => r.driverId === driverId)

      let effectiveKm = nominalSprintKm
      if (res) {
        if (res.status === 'DNS') effectiveKm = 0
        else if (res.status.startsWith('DNF'))
          effectiveKm = Math.round(lapKm * Math.max(0, res.lapsCompleted))
      }
      if (effectiveKm <= 0) continue

      const tipo = String(comp.component_type || '')
      if (tipo === 'engine') {
        await teamManagementService
          .recordEngineUsage({
            careerId,
            componentId: compId,
            sessionType: 'SPRINT',
            distanceKm: effectiveKm,
            stressLevel: 'MEDIUM',
            operatingTempC: 110,
            circuitId: event.circuit_id,
            round: event.round,
            idempotencyKey: `ENGINE_USAGE_${careerId}_${eventId}_SPRINT_${compId}`,
          })
          .catch((engineErr) => {
            console.warn(
              `Aviso: falha ao registrar desgaste do motor ${compId} na Sprint:`,
              engineErr,
            )
          })
        wearApplied++
      } else if (tipo === 'floor' || tipo === 'diffuser') {
        await teamManagementService
          .recordFloorDiffuserUsage({
            careerId,
            componentId: compId,
            sessionType: 'SPRINT',
            distanceKm: effectiveKm,
            circuitId: event.circuit_id,
            round: event.round,
            trackName: `${event.track_name} (Sprint)`,
            idempotencyKey: `AERO_USAGE_${careerId}_${eventId}_SPRINT_${compId}`,
          })
          .catch((aeroErr) => {
            console.warn(`Aviso: falha ao registrar desgaste aero ${compId} na Sprint:`, aeroErr)
          })
        wearApplied++
      } else {
        const key = `GENERIC_USAGE_${careerId}_${eventId}_SPRINT_${compId}`
        const jaTem = await pb
          .collection('career_receipts')
          .getFirstListItem<CareerReceiptRecord>(`idempotency_key = "${key}"`)
          .catch(() => null)
        if (jaTem) continue

        const wear = tipo === 'brakes' ? 3 : 2
        const antes = Number(comp.condition_pct) || 100
        const depois = Math.max(0, antes - wear)
        const kmAntes = Number(comp.mileage_km) || 0

        await pb.collection('car_components').update(compId, {
          condition_pct: depois,
          mileage_km: Math.round((kmAntes + effectiveKm) * 10) / 10,
        })
        await pb.collection('career_receipts').create({
          career_id: careerId,
          user_id: pb.authStore.record?.id || '',
          action_type: 'COMPONENT_USAGE_RECORDED',
          idempotency_key: key,
          payload: {
            componentId: compId,
            componentType: tipo,
            sessionType: 'SPRINT',
            eventId,
            distanceKm: effectiveKm,
            wearDelta: wear,
            conditionBefore: antes,
            conditionAfter: depois,
            recovery: true,
          },
          status: 'EXECUTED',
        })
        wearApplied++
      }
    }
    steps.push(`desgaste da Sprint verificado/aplicado em ${wearApplied} peças (idempotente)`)
  } catch (errWear) {
    steps.push(`aviso: desgaste da Sprint não aplicado (${String(errWear)})`)
  }

  // ---------- 6. Recibo próprio da recuperação da Sprint ----------
  const receiptKey = `SPRINT_COMPLETED_${careerId}_${eventId}`
  const jaExiste = await pb
    .collection('career_receipts')
    .getFirstListItem<CareerReceiptRecord>(`idempotency_key = "${receiptKey}"`)
    .catch(() => null)
  if (!jaExiste) {
    await pb.collection('career_receipts').create({
      career_id: careerId,
      user_id: pb.authStore.record?.id || '',
      action_type: 'SPRINT_COMPLETED',
      idempotency_key: receiptKey,
      payload: {
        round: event.round,
        eventId,
        winner: winnerItem?.driverId,
        recovered: true,
        recoveredAt: new Date().toISOString(),
        reason:
          'Fechamento da Sprint não consolidou; recuperado do sprintInteractiveState sem re-simular.',
      },
      status: 'EXECUTED',
    })
    steps.push('recibo SPRINT_COMPLETED gravado')
  }

  return {
    success: true,
    alreadyDone: false,
    steps,
    winner: winnerItem?.driverName || winnerItem?.driverId,
    positions: officialSprintClassification.length,
    pointsAwarded: Object.values(officialSprintPoints).reduce((a, b) => a + b, 0),
    wearApplied,
    message: `Sprint de ${event.track_name} recuperada e homologada: ${officialSprintClassification.length} pilotos classificados.`,
  }
}

/**
 * Dispatcher de recuperação: cobre Sprint e GP principal na ordem canônica do
 * fim de semana (a Sprint é disputada antes do GP). Usado pelo painel
 * RECOVERABLE do hub e por qualquer ponto que não saiba qual sessão falhou.
 */
export async function recoverUnconsolidatedEvent(eventId: string): Promise<RecoveryResult> {
  let event = await pb.collection('season_events').getOne<SeasonEventRecord>(eventId)
  const steps: string[] = []
  let last: RecoveryResult | null = null

  if (diagnoseUnconsolidatedSprint(event).canRecover) {
    last = await recoverUnconsolidatedSprint(eventId)
    steps.push(...last.steps)
    event = await pb.collection('season_events').getOne<SeasonEventRecord>(eventId)
  }

  if (diagnoseUnconsolidatedRace(event).canRecover) {
    last = await recoverUnconsolidatedRace(eventId)
    steps.push(...last.steps)
    event = await pb.collection('season_events').getOne<SeasonEventRecord>(eventId)
  }

  if (!last) {
    return {
      success: false,
      alreadyDone: true,
      steps,
      message: 'Nenhum resultado pendente de homologação neste evento.',
    }
  }

  return { ...last, steps, message: last.message }
}
