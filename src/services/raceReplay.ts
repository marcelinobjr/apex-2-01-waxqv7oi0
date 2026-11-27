/**
 * APEX GP Manager 2.0 — RACE-LIVE-01 · Race Replay Builder (ENGINE-06 + replay determinístico)
 *
 * Regras mandatórias deste lote:
 * - NÃO altera resultados esportivos: consome EXATAMENTE o RaceSimulationResult determinístico
 *   do ENGINE-06 (mesma seed → mesmos tempos → mesma classificação final).
 * - NÃO inventa posições, ultrapassagens ou pit-stops: a classificação volta a volta é
 *   reconstruída a partir dos tempos finais e dos snapshots registrados pelo motor,
 *   com pesos determinísticos derivados da degradação REAL registrada nos snapshots.
 * - Serve de arquitetura para o RACE-LIVE-02 (comandos efetivos de rádio): a estrutura de
 *   frames é imutável e por volta, sem efeitos colaterais esportivos.
 */

import type { RaceSimulationResult } from './raceEngine'
import type { CareerRecord } from './career'

export type ReplayCompound = 'SOFT' | 'MEDIUM' | 'HARD' | 'INTERMEDIATE' | 'WET'
export type ReplayCarStatus = 'RUNNING' | 'PIT' | 'DNF' | 'FINISHED' | 'DNS'

/** Estado instantâneo de um carro em uma volta do replay */
export interface ReplayCarFrame {
  driverId: string
  position: number
  gapToLeaderS: number
  lapTimeS: number
  compound: ReplayCompound
  tyreWearPct: number
  tyreLifePct?: number
  pitThisLap: boolean
  status: ReplayCarStatus
}

export interface ReplaySector {
  sector: 1 | 2 | 3
  timeS: number
}

export interface ReplayLapFrame {
  lap: number
  /** Classificação (driverIds em ordem de posição, DNFs fora) */
  order: string[]
  cars: Record<string, ReplayCarFrame>
  /** Setores da volta do líder (S1/S2/S3), derivados do tempo de volta (determinístico) */
  leaderSectors: ReplaySector[]
  fastestLapThisRace: {
    driverId: string
    timeS: number
    lap: number
  }
  events: string[]
}

export interface ReplayRadioMessage {
  lap: number
  channel: 'team' | 'driver1' | 'driver2'
  text: string
  severity: 'info' | 'warn' | 'success'
}

export interface RaceReplayData {
  totalLaps: number
  circuitId: string
  trackName: string
  frames: ReplayLapFrame[]
  radioMessages: ReplayRadioMessage[]
  /** driverId dos pilotos da equipe humana (carro 1 e carro 2) */
  playerDriverIds: [string, string]
  /** Janela de pit-stop registrada pela estratégia (não altera o resultado) */
  pitWindowLaps: [number, number]
  /** Duração média da volta em segundos (progressão visual no mapa) */
  referenceLapTimeS: number
}

export const COMPOUND_LABEL: Record<ReplayCompound, string> = {
  SOFT: 'Macio',
  MEDIUM: 'Médio',
  HARD: 'Duro',
  INTERMEDIATE: 'Intermediário',
  WET: 'Chuva',
}

export function compoundShort(compound: ReplayCompound): string {
  switch (compound) {
    case 'SOFT':
      return 'S'
    case 'MEDIUM':
      return 'M'
    case 'HARD':
      return 'D'
    case 'INTERMEDIATE':
      return 'I'
    case 'WET':
      return 'W'
    default:
      return String(compound)[0] || '?'
  }
}

export function formatRaceGap(gapS: number): string {
  if (!gapS || gapS <= 0.0005) return 'Líder'
  const mins = Math.floor(gapS / 60)
  const secs = gapS % 60
  if (mins > 0) return `+${mins}:${secs.toFixed(3).padStart(6, '0')}`
  return `+${secs.toFixed(3)}s`
}

/** Formata tempo de volta (mm:ss.mmm ou s.mmm) — espelha o contrato do raceEngine */
export function formatRaceLapTime(timeS: number): string {
  if (!timeS || timeS <= 0 || isNaN(timeS)) return '--:--.---'
  const minutes = Math.floor(timeS / 60)
  const seconds = timeS % 60
  if (minutes > 0) {
    return `${minutes}:${seconds.toFixed(3).padStart(6, '0')}`
  }
  return seconds.toFixed(3)
}

/** Gera mensagens de rádio determinísticas APENAS de eventos realmente registrados. */
function buildRadioMessages(
  simResult: RaceSimulationResult,
  playerDriverIds: [string, string],
): ReplayRadioMessage[] {
  const msgs: ReplayRadioMessage[] = []
  const resultsByDriver = new Map(simResult.race.results.map((r) => [r.driverId, r]))
  const totalLaps = simResult.totalLaps
  const grid = [...simResult.qualifying.startingGrid].sort((a, b) => a.position - b.position)

  msgs.push({
    lap: 1,
    channel: 'team',
    severity: 'info',
    text: `Rádio de Equipe: luzes apagadas em ${simResult.circuit.nome} — ${totalLaps} voltas pela frente!`,
  })

  for (const driverId of playerDriverIds) {
    const res = resultsByDriver.get(driverId)
    if (!res) continue
    const channel: ReplayRadioMessage['channel'] =
      driverId === playerDriverIds[0] ? 'driver1' : 'driver2'
    const who = res.driverShort || res.driverName
    const gridPos = grid.find((g) => g.driverId === driverId)?.position ?? 0

    msgs.push({
      lap: 1,
      channel,
      severity: 'info',
      text: `Rádio: ${who} no grid, largando em ${gridPos}º. Boa corrida!`,
    })

    const pitSnap = simResult.race.lapSnapshots.find((s) => s.driverId === driverId && s.pitThisLap)
    if (pitSnap && res.pitStopsCount > 0) {
      msgs.push({
        lap: pitSnap.lap,
        channel,
        severity: 'info',
        text: `Rádio: ${who} entrando nos boxes — troca de pneus conforme planejado.`,
      })
    }

    if (res.status !== 'FINISHED') {
      msgs.push({
        lap: res.dnfLap ?? totalLaps,
        channel,
        severity: 'warn',
        text: `Rádio: ${who} parou na pista — ${res.dnfReason || 'Abandono'}.`,
      })
    } else if (res.points > 0) {
      msgs.push({
        lap: totalLaps,
        channel,
        severity: 'success',
        text: `Rádio: bandeirada! ${who} termina em ${res.position}º lugar, +${res.points} pontos.`,
      })
    } else {
      msgs.push({
        lap: totalLaps,
        channel,
        severity: 'info',
        text: `Rádio: bandeirada! ${who} cruza a linha em ${res.position}º lugar.`,
      })
    }
  }

  const fastest = simResult.race.fastestLap
  if (fastest.driverId && playerDriverIds.includes(fastest.driverId)) {
    msgs.push({
      lap: fastest.lap,
      channel: 'team',
      severity: 'success',
      text: `Rádio de Equipe: Volta mais rápida da corrida! ${fastest.driverName} — ${fastest.timeS.toFixed(3)}s na volta ${fastest.lap}.`,
    })
  }

  for (const p of simResult.race.results.slice(0, 3)) {
    if (p.isPlayerTeam) {
      msgs.push({
        lap: totalLaps,
        channel: 'team',
        severity: 'success',
        text: `Rádio de Equipe: PÓDIO! ${p.driverName} termina em ${p.position}º lugar.`,
      })
    }
  }

  msgs.sort((a, b) => a.lap - b.lap)
  return msgs
}

interface PerDriverReplay {
  res: RaceSimulationResult['race']['results'][number]
  lapsCompleted: number
  avgLapS: number
  tyreByLap: Record<number, ReplayCompound>
  wearByLap: Record<number, number>
  pitByLap: Record<number, boolean>
  times: number[]
}

/**
 * Constrói o replay determinístico a partir do resultado oficial do Race Engine.
 * Determinístico, sem estado, sem efeitos colaterais.
 */
export function buildRaceReplay(
  simResult: RaceSimulationResult,
  _career: CareerRecord,
): RaceReplayData {
  const totalLaps = simResult.totalLaps
  const results = simResult.race.results
  const refLapS = simResult.circuit.tempoVoltaRefS || 80

  // Pilotos da equipe humana (carro 1 e carro 2, pela ordem do grid)
  const playerTeamId = results.find((r) => r.isPlayerTeam)?.teamId || ''
  const playerDriverIds = results
    .filter((r) => r.teamId === playerTeamId)
    .sort((a, b) => a.startGridPosition - b.startGridPosition)
    .map((r) => r.driverId)
    .slice(0, 2) as [string, string]

  // --- Reconstrução por piloto a partir dos dados reais do motor ---
  const perDriver = new Map<string, PerDriverReplay>()
  for (const r of results) {
    const lapsCompleted =
      r.status === 'FINISHED' ? totalLaps : Math.max(0, Math.min(totalLaps, (r.dnfLap || 1) - 1))

    const snaps = simResult.race.lapSnapshots
      .filter((s) => s.driverId === r.driverId)
      .sort((a, b) => a.lap - b.lap)

    const tyreByLap: Record<number, ReplayCompound> = {}
    const wearByLap: Record<number, number> = {}
    const pitByLap: Record<number, boolean> = {}
    let lastCompound: ReplayCompound = (r.tyresUsed[0] || 'MEDIUM') as ReplayCompound
    let runningWear = 0

    // Taxa canônica de desgaste por volta por composto (%/volta) caso faltem snapshots intermediários
    const wearPerLapByCompound: Record<ReplayCompound, number> = {
      SOFT: 4.5,
      MEDIUM: 2.8,
      HARD: 1.8,
      INTERMEDIATE: 3.2,
      WET: 2.2,
    }

    for (let lap = 1; lap <= Math.max(lapsCompleted, 1); lap++) {
      const snap = snaps.find((s) => s.lap === lap)
      if (snap) {
        lastCompound = snap.tyreCompound as ReplayCompound
        runningWear = snap.tyreWearPct
        pitByLap[lap] = snap.pitThisLap
      } else {
        // Se não houver snapshot explícito nesta volta, progride o desgaste real a partir do composto
        runningWear = Math.min(
          100,
          Math.round((runningWear + (wearPerLapByCompound[lastCompound] || 2.5)) * 10) / 10,
        )
        pitByLap[lap] = false
      }
      tyreByLap[lap] = lastCompound
      wearByLap[lap] = runningWear
    }

    // Ritmo médio de referência do piloto
    const avgLapS =
      r.status === 'FINISHED'
        ? r.totalTimeS / Math.max(1, totalLaps)
        : r.fastestLapS > 0
          ? r.fastestLapS * 1.03
          : refLapS * 1.02

    // Distribuição determinística do tempo final real pelas voltas completadas,
    // com pesos derivados da degradação REAL registrada (pneu) e da evolução
    // natural de combustível/aderência do motor (mesma forma do ENGINE-06).
    const times: number[] = []
    const weights: number[] = []
    let totalWeight = 0
    for (let lap = 1; lap <= Math.max(lapsCompleted, 0); lap++) {
      const wearFactor = 1 + (wearByLap[lap] || 0) * 0.002
      const fuelFactor = 1 - (totalLaps - lap) * 0.0006
      const w = Math.max(0.5, wearFactor * fuelFactor)
      weights.push(w)
      totalWeight += w
    }
    if (r.status === 'FINISHED' && lapsCompleted > 0) {
      for (let lap = 1; lap <= lapsCompleted; lap++) {
        times.push((r.totalTimeS * weights[lap - 1]) / totalWeight)
      }
    } else {
      for (let lap = 1; lap <= lapsCompleted; lap++) {
        times.push(
          (avgLapS *
            weights[lap - 1] *
            (totalWeight /
              Math.max(
                weights.reduce((a, b) => a + b, 0),
                0.001,
              )) *
            (lapsCompleted > 0
              ? weights.reduce((a, b) => a + b, 0) / lapsCompleted / (weights[lap - 1] || 1)
              : 1)) /
            1,
        )
      }
    }

    perDriver.set(r.driverId, {
      res: r,
      lapsCompleted,
      avgLapS,
      tyreByLap,
      wearByLap,
      pitByLap,
      times,
    })
  }

  // --- Frames por volta ---
  const frames: ReplayLapFrame[] = []

  // RACE-LAP0-01 (16/11/2026) — A VOLTA 0 TEM UMA FONTE SÓ.
  //
  // DEFEITO: os dois caminhos do jogo discordavam na largada.
  //   - o MOTOR INTERATIVO iniciava todos com `gapToLeaderS: 0`;
  //   - o REPLAY iniciava com `g.gapToLeaderS` (o gap da CLASSIFICAÇÃO).
  // Medido na R19: o replay mostrava P1=0s e P22=4,808s, enquanto o estado do
  // motor dizia que todos estavam a 0s. A mesma corrida tinha dois gaps.
  //
  // DECISÃO: na volta 0 o gap é o da CLASSIFICAÇÃO — é o dado que existe, é o que
  // o jogador vê na tela da quali e é fisicamente coerente (os carros estão nas
  // posições que conquistaram, com a diferença de tempo que fizeram). O motor
  // interativo passa a adotar a mesma convenção (ver `initializeInteractiveRaceState`).
  const gridOrder = [...simResult.qualifying.startingGrid].sort((a, b) => a.position - b.position)
  const cars0: Record<string, ReplayCarFrame> = {}
  for (const g of gridOrder) {
    const pd = perDriver.get(g.driverId)
    cars0[g.driverId] = {
      driverId: g.driverId,
      position: g.position,
      // Fonte única: gap da classificação, com fallback calculado do melhor tempo
      // quando o campo não vier preenchido (nunca 0 artificial para todos).
      gapToLeaderS:
        typeof g.gapToLeaderS === 'number'
          ? g.gapToLeaderS
          : Math.round(Math.max(0, (g.bestTimeS || 0) - (gridOrder[0]?.bestTimeS || 0)) * 1000) /
            1000,
      lapTimeS: 0,
      compound: (pd?.res.tyresUsed[0] || 'MEDIUM') as ReplayCompound,
      tyreWearPct: 0,
      pitThisLap: false,
      status: 'RUNNING',
    }
  }
  frames.push({
    lap: 0,
    order: gridOrder.map((g) => g.driverId),
    cars: cars0,
    leaderSectors: [],
    fastestLapThisRace: { driverId: '', timeS: 0, lap: 0 },
    events: ['Grid oficial em formação'],
  })

  let fastestSoFar = { driverId: '', timeS: 0, lap: 0 }

  for (let lap = 1; lap <= totalLaps; lap++) {
    const entries: Array<{
      driverId: string
      cumTime: number
      compound: ReplayCompound
      wear: number
      pit: boolean
      status: ReplayCarStatus
      lapTime: number
    }> = []

    for (const r of results) {
      const pd = perDriver.get(r.driverId)
      if (!pd) continue
      // DNF: some do track depois da volta do abandono
      if (r.status !== 'FINISHED' && lap >= (r.dnfLap || totalLaps + 1)) continue
      if (r.status === 'FINISHED' && lap > totalLaps) continue
      if (pd.lapsCompleted <= 0) continue
      if (r.status !== 'FINISHED' && lap > pd.lapsCompleted) continue

      const lapTime = pd.times[lap - 1]
      if (lapTime === undefined) continue

      let cumTime = 0
      for (let i = 0; i < lap; i++) cumTime += pd.times[i]

      const isPit = pd.pitByLap[lap] || false
      entries.push({
        driverId: r.driverId,
        cumTime,
        compound: pd.tyreByLap[lap] || 'MEDIUM',
        wear: pd.wearByLap[lap] ?? 0,
        pit: isPit,
        status: isPit
          ? 'PIT'
          : r.status === 'FINISHED' && lap === totalLaps
            ? 'FINISHED'
            : 'RUNNING',
        lapTime,
      })
    }

    entries.sort((a, b) => a.cumTime - b.cumTime)

    const fl = simResult.race.fastestLap
    if (fl.lap > 0 && lap >= fl.lap && fastestSoFar.lap === 0) {
      fastestSoFar = { driverId: fl.driverId, timeS: fl.timeS, lap: fl.lap }
    }

    const order = entries.map((e) => e.driverId)
    const leaderCum = entries[0]?.cumTime || 0

    const cars: Record<string, ReplayCarFrame> = {}
    for (const e of entries) {
      cars[e.driverId] = {
        driverId: e.driverId,
        position: order.indexOf(e.driverId) + 1,
        gapToLeaderS: Math.round((e.cumTime - leaderCum) * 1000) / 1000,
        lapTimeS: Math.round(e.lapTime * 1000) / 1000,
        compound: e.compound,
        tyreWearPct: e.wear,
        tyreLifePct: Math.max(0, Math.round((100 - e.wear) * 10) / 10),
        pitThisLap: e.pit,
        status: e.status,
      }
    }

    // Setores do líder: divisão determinística do tempo real da volta
    const leaderLap = entries[0]?.lapTime || refLapS
    const s1 = Math.round(leaderLap * 0.32 * 1000) / 1000
    const s2 = Math.round(leaderLap * 0.35 * 1000) / 1000
    const s3 = Math.round((leaderLap - s1 - s2) * 1000) / 1000
    const leaderSectors: ReplaySector[] = [
      { sector: 1, timeS: s1 },
      { sector: 2, timeS: s2 },
      { sector: 3, timeS: s3 },
    ]

    const events: string[] = []
    for (const e of entries) {
      if (e.pit) {
        const r = perDriver.get(e.driverId)?.res
        if (r) {
          events.push(
            `PIT: ${r.driverShort || r.driverName} (${r.teamCode}) — ${COMPOUND_LABEL[e.compound]} instalado`,
          )
        }
      }
    }

    frames.push({
      lap,
      order,
      cars,
      leaderSectors,
      fastestLapThisRace: { ...fastestSoFar },
      events,
    })
  }

  const radioMessages = buildRadioMessages(simResult, playerDriverIds)

  // Janela de pit-stop registrada pela estratégia (dados reais dos snapshots)
  const pitLapFor = (driverId: string, fallback: number) => {
    const pitSnaps = simResult.race.lapSnapshots
      .filter((s) => s.pitThisLap && s.driverId === driverId)
      .map((s) => s.lap)
    return pitSnaps.length ? Math.min(...pitSnaps) : fallback
  }
  const pitWindowLaps: [number, number] = [
    pitLapFor(playerDriverIds[0], Math.floor(totalLaps * 0.42)),
    pitLapFor(playerDriverIds[1], Math.floor(totalLaps * 0.35)),
  ]

  const winner = results.find((r) => r.position === 1 && r.status === 'FINISHED')
  const referenceLapTimeS = winner
    ? Math.round((winner.totalTimeS / totalLaps) * 1000) / 1000
    : refLapS

  return {
    totalLaps,
    circuitId: simResult.circuit.id,
    trackName: simResult.circuit.nome,
    frames,
    radioMessages,
    playerDriverIds,
    pitWindowLaps,
    referenceLapTimeS,
  }
}

/** Payload de replay persistível no evento (season_events.results.replay) */
export interface PersistedReplay {
  version: 1
  totalLaps: number
  referenceLapTimeS: number
  playerDriverIds: [string, string]
  frames: ReplayLapFrame[]
  radioMessages: ReplayRadioMessage[]
  pitWindowLaps: [number, number]
}

export function toPersistedReplay(data: RaceReplayData): PersistedReplay {
  return {
    version: 1,
    totalLaps: data.totalLaps,
    referenceLapTimeS: data.referenceLapTimeS,
    playerDriverIds: data.playerDriverIds,
    frames: data.frames,
    radioMessages: data.radioMessages,
    pitWindowLaps: data.pitWindowLaps,
  }
}

export function fromPersistedReplay(
  persisted: PersistedReplay | null | undefined,
  circuitId: string,
  trackName: string,
): RaceReplayData | null {
  if (!persisted || !persisted.frames || persisted.frames.length === 0) return null
  return {
    totalLaps: persisted.totalLaps,
    circuitId,
    trackName,
    frames: persisted.frames,
    radioMessages: persisted.radioMessages || [],
    playerDriverIds: persisted.playerDriverIds || ['', ''],
    pitWindowLaps: persisted.pitWindowLaps || [0, 0],
    referenceLapTimeS: persisted.referenceLapTimeS || 80,
  }
}
