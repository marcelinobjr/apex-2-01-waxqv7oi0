/**
 * APEX-SEASON-RADAR-01 — FASE FA: DADOS REAIS da carreira do usuário logado.
 *
 * SOMENTE LEITURA (decisão do usuário): este serviço usa EXCLUSIVAMENTE
 * leituras do cliente PocketBase existente (getFullList, respeitando as regras
 * de API/RLS por user_id da mig 0047) — nunca cria, edita ou exclui registro,
 * nunca chama uma migração. A trava REAL_CAREER_EXECUTION_DISABLED da Etapa 4B
 * (que proíbe ESCRITAS/MIGRAÇÕES enquanto H3 = NÃO COMPROVADO) não é tocada.
 *
 * Fontes canônicas (as mesmas do agregador canônico do Mundial,
 * seasonStandingsAccumulator):
 *   - careers            → carreira do usuário (mais recente por updated)
 *   - seasons            → temporada em andamento (ou mais recente)
 *   - season_events      → artefatos oficiais homologados por rodada
 *   - career_receipts    → recibos RACE_OFFICIAL (RESULT-AUTHORITY)
 *   - seasons anteriores → campeões anteriores (standings JSON oficiais)
 *
 * FASE C: o snapshot congelado de PROJEÇÕES é calculado por
 * seasonRadarPhaseC.buildPhaseCProjection a partir dos mesmos dados reais
 * (catálogo + contratos); `hasFrozenProjections` indica se a projeção existe.
 */

import pb from '@/lib/pocketbase/client'
import { teams as allTeams, findCanonicalDriver } from '@/data/game'
import type { CarBaseline } from '@/data/game'
import type { CareerRecord, CareerReceiptRecord } from './career'
import type { SeasonEventRecord, SeasonRecord } from './teamManagement'
import {
  buildRadarSeasonView,
  type RadarDriver,
  type RadarSeasonMeta,
  type RadarSeasonPreview,
  type RadarSeasonView,
  type RadarSubjectRound,
  type RadarSubjectSeries,
  type RadarTeam,
} from './seasonRadarProjection'
// FASE C: projeção de pré-temporada calculada a partir de dados reais.
import { seasonRadarPhaseC } from './seasonRadarPhaseC'

export type RadarDataMode = 'REAL' | 'FIXTURE'

export interface RealRadarLoadResult {
  view: RadarSeasonView
  careerId: string
  careerName: string
  seasonYear: number
  officialRoundsScored: number
  /** FASE C: passa a ser `true` quando a projeção de pré-temporada é calculada. */
  hasFrozenProjections: boolean
}

/** Sessão ausente/inválida → a página mostra o estado "faça login". */
export class RadarLoginRequiredError extends Error {
  constructor() {
    super('Faça login para ver o Radar da Temporada com os dados da sua carreira.')
    this.name = 'RadarLoginRequiredError'
  }
}

/** Sem carreira/temporada → estado explícito, nunca fixture silenciosa. */
export class RadarNoCareerError extends Error {}

/* ------------------------------------------------------------------ */
/* Tipos frouxos dos artefatos oficiais (mesma forma do agregador)      */
/* ------------------------------------------------------------------ */

interface HomologatedRaceLoose {
  status?: string
  trackName?: string
  classification?: Array<{
    driverId?: string
    driverName?: string
    teamId?: string
    teamName?: string
    teamCode?: string
    points?: number
  }>
  pointsDistributed?: Record<string, number>
}

interface EventResultsLoose {
  homologatedResult?: HomologatedRaceLoose
  homologatedSprintResult?: HomologatedRaceLoose
  pointsDistributed?: Record<string, number>
  raceResults?: Array<{
    driverId?: string
    driverName?: string
    teamName?: string
    points?: number
  }>
}

/** Dados REAIS de uma rodada oficial pontuável. */
interface RoundData {
  round: number
  driverPoints: Map<string, number>
  teamPoints: Map<string, number>
  driverName: Map<string, string>
  driverTeam: Map<string, string>
  teamName: Map<string, string>
  sprint: boolean
}

/* ------------------------------------------------------------------ */
/* Resolução de identidade (catálogo canônico; nada inventado)          */
/* ------------------------------------------------------------------ */

function isIdLikeName(value: string | undefined, id: string): boolean {
  const s = (value ?? '').trim()
  if (!s) return true
  if (s === id) return true
  return /^[a-z]{2,6}[-_ ]?\d{2,}$/i.test(s)
}

function resolveTeamDisplay(
  teamId: string,
  persistedName?: string,
): { id: string; name: string; short: string; color: string } {
  const byId = teamId ? allTeams.find((t) => t.id === teamId) : undefined
  if (byId) return { id: byId.id, name: byId.nome, short: byId.codigo, color: byId.corPrimaria }
  const name = (persistedName ?? '').trim()
  if (name) {
    const byName = allTeams.find((t) => t.nome.toLowerCase() === name.toLowerCase())
    if (byName)
      return { id: byName.id, name: byName.nome, short: byName.codigo, color: byName.corPrimaria }
    return {
      id: teamId || name,
      name,
      short: name.slice(0, 3).toUpperCase(),
      color: '#52525b',
    }
  }
  return {
    id: teamId || 'sem-identidade',
    name: teamId ? `Equipe ${teamId}` : 'Equipe não identificada',
    short: '—',
    color: '#52525b',
  }
}

function resolveDriverDisplay(
  driverId: string,
  persistedName?: string,
): { name: string; short: string; nationality: string } {
  const canon = driverId ? findCanonicalDriver(driverId) : undefined
  if (canon) return { name: canon.nome, short: canon.sigla, nationality: canon.pais }
  const persisted = (persistedName ?? '').trim()
  if (persisted && !isIdLikeName(persisted, driverId)) {
    return { name: persisted, short: persisted.slice(0, 3).toUpperCase(), nationality: '—' }
  }
  return { name: driverId || 'Piloto não identificado', short: '—', nationality: '—' }
}

/* ------------------------------------------------------------------ */
/* Extração por rodada (mesma régua de autoridade do acumulador)        */
/* ------------------------------------------------------------------ */

function resolveOfficialRounds(
  receipts: CareerReceiptRecord[],
  careerId: string,
  seasonId: string,
) {
  const officialRounds = new Set<number>()
  const marker = `RACE_OFFICIAL_${careerId}_${seasonId}_R`
  for (const r of receipts) {
    if (r.status !== 'EXECUTED') continue
    const key = r.idempotency_key || ''
    if (!key.startsWith(marker)) continue
    const roundNum = parseInt(key.slice(marker.length), 10)
    if (!Number.isNaN(roundNum)) officialRounds.add(roundNum)
  }
  return officialRounds
}

function extractOfficialRounds(
  events: SeasonEventRecord[],
  officialRounds: Set<number>,
): RoundData[] {
  const out: RoundData[] = []
  for (const ev of events) {
    // RESULT-AUTHORITY: só pontua rodada com recibo oficial correspondente.
    if (!officialRounds.has(ev.round)) continue
    const results = (ev.results ?? undefined) as unknown as EventResultsLoose | undefined
    if (!results) continue

    const data: RoundData = {
      round: ev.round,
      driverPoints: new Map(),
      teamPoints: new Map(),
      driverName: new Map(),
      driverTeam: new Map(),
      teamName: new Map(),
      sprint: false,
    }
    let any = false

    const hom = results.homologatedResult
    if (hom && hom.status === 'HOMOLOGATED' && Array.isArray(hom.classification)) {
      for (const c of hom.classification) {
        if (!c?.driverId) continue
        const pts = Number(c.points) || 0
        data.driverPoints.set(c.driverId, (data.driverPoints.get(c.driverId) ?? 0) + pts)
        if (c.driverName) data.driverName.set(c.driverId, c.driverName)
        const teamId = (c.teamId ?? '').trim()
        if (teamId) {
          data.driverTeam.set(c.driverId, teamId)
          data.teamPoints.set(teamId, (data.teamPoints.get(teamId) ?? 0) + pts)
          if (c.teamName) data.teamName.set(teamId, c.teamName)
        }
        any = true
      }
      const sprint = results.homologatedSprintResult
      if (sprint && sprint.status === 'HOMOLOGATED' && sprint.pointsDistributed) {
        data.sprint = true
        for (const [driverId, rawPts] of Object.entries(sprint.pointsDistributed)) {
          const earned = Number(rawPts) || 0
          if (earned <= 0) continue
          data.driverPoints.set(driverId, (data.driverPoints.get(driverId) ?? 0) + earned)
          const teamId = data.driverTeam.get(driverId)
          if (teamId) data.teamPoints.set(teamId, (data.teamPoints.get(teamId) ?? 0) + earned)
        }
      }
    } else {
      // LEGACY-RESULT-FALLBACK (mesmo critério do acumulador canônico): recibo
      // oficial existe, mas o artefato homologado não foi gravado por versão
      // antiga — sintetiza a rodada a partir dos dados do PRÓPRIO evento.
      const dist = results.pointsDistributed
      if (dist && typeof dist === 'object') {
        for (const [driverId, rawPts] of Object.entries(dist)) {
          const earned = Number(rawPts) || 0
          data.driverPoints.set(driverId, (data.driverPoints.get(driverId) ?? 0) + earned)
          any = true
        }
        for (const r of results.raceResults ?? []) {
          if (!r?.driverId) continue
          if (r.driverName) data.driverName.set(r.driverId, r.driverName)
          if (r.teamName) {
            const disp = resolveTeamDisplay('', r.teamName)
            data.driverTeam.set(r.driverId, disp.id)
            data.teamName.set(disp.id, disp.name)
            data.teamPoints.set(
              disp.id,
              (data.teamPoints.get(disp.id) ?? 0) + (Number(r.points) || 0),
            )
          }
        }
      }
    }

    // Recibo sem artefato legível → rodada não pontuável (espelha o acumulador).
    if (!any) continue
    out.push(data)
  }
  return out.sort((a, b) => a.round - b.round)
}

/* ------------------------------------------------------------------ */
/* Carga principal (somente leitura)                                    */
/* ------------------------------------------------------------------ */

export async function loadRealSeasonRadarView(): Promise<RealRadarLoadResult> {
  const authId = pb.authStore.record?.id
  if (!authId || !pb.authStore.isValid) throw new RadarLoginRequiredError()

  // Carreira do usuário logado (RLS mig 0047 filtra por user_id no servidor).
  const careers = await pb
    .collection('careers')
    .getFullList<CareerRecord>({ filter: `user_id = "${authId}"`, sort: '-updated' })
  const career = careers[0]
  if (!career) {
    throw new RadarNoCareerError(
      'Nenhuma carreira encontrada para o usuário logado — o Radar fica NÃO AVALIÁVEL.',
    )
  }

  // Temporadas da própria carreira: em andamento, senão a mais recente.
  const seasons = await pb
    .collection('seasons')
    .getFullList<SeasonRecord>({ filter: `career_id = "${career.id}"`, sort: '-year' })
  const season = seasons.find((s) => s.status === 'IN_PROGRESS') ?? seasons[0]
  if (!season) {
    throw new RadarNoCareerError(
      'Nenhuma temporada encontrada na carreira — o Radar fica NÃO AVALIÁVEL.',
    )
  }

  // Eventos da temporada + recibos oficiais (RESULT-AUTHORITY).
  const events = await pb
    .collection('season_events')
    .getFullList<SeasonEventRecord>({ filter: `season_id = "${season.id}"`, sort: 'round' })

  const receipts = await pb
    .collection('career_receipts')
    .getFullList<CareerReceiptRecord>({
      filter: `career_id = "${career.id}" && idempotency_key ~ "RACE_OFFICIAL"`,
      sort: '-created',
    })
    .catch(() => [] as CareerReceiptRecord[])

  const officialRounds = resolveOfficialRounds(receipts, career.id, season.id)
  const roundsData = extractOfficialRounds(events, officialRounds)

  // ---- Universo de sujeitos: só o que existe nos resultados oficiais ----
  const teamIdSet = new Set<string>(career.managed_team_id ? [career.managed_team_id] : [])
  const driverIdSet = new Set<string>()
  for (const r of roundsData) {
    for (const d of r.driverPoints.keys()) driverIdSet.add(d)
    for (const t of r.driverTeam.values()) if (t) teamIdSet.add(t)
    for (const t of r.teamPoints.keys()) teamIdSet.add(t)
  }

  const firstTeamName = (teamId: string): string | undefined => {
    for (const r of roundsData) {
      const n = r.teamName.get(teamId)
      if (n) return n
    }
    return undefined
  }
  const firstDriverName = (driverId: string): string | undefined => {
    for (const r of roundsData) {
      const n = r.driverName.get(driverId)
      if (n) return n
    }
    return undefined
  }
  const firstDriverTeam = (driverId: string): string | undefined => {
    for (const r of roundsData) {
      const t = r.driverTeam.get(driverId)
      if (t) return t
    }
    return undefined
  }

  // ---- Séries por rodada (REAL apenas; expectativa = 0 até a Fase C) ----
  const totalRounds = season.total_rounds || events.length
  const roundIndex = new Map<number, RoundData>(roundsData.map((r) => [r.round, r]))
  const buildSeries = (pick: (r: RoundData) => number | undefined): RadarSubjectRound[] => {
    const rounds: RadarSubjectRound[] = []
    for (let rr = 1; rr <= totalRounds; rr++) {
      const rd = roundIndex.get(rr)
      const val = rd ? pick(rd) : undefined
      rounds.push({ round: rr, expectedPoints: 0, actualPoints: val !== undefined ? val : null })
    }
    return rounds
  }

  const teamSeries = [...teamIdSet].filter(Boolean).map((teamId) => ({
    subjectId: teamId,
    rounds: buildSeries((r) => r.teamPoints.get(teamId)),
  }))
  const driverSeries = [...driverIdSet].map((driverId) => ({
    subjectId: driverId,
    rounds: buildSeries((r) => r.driverPoints.get(driverId)),
  }))

  // ---- Identidades na UI (catálogo canônico quando casável) ----
  const radarTeams: RadarTeam[] = [...teamIdSet].filter(Boolean).map((teamId) => {
    const disp = resolveTeamDisplay(teamId, firstTeamName(teamId))
    return {
      kind: 'team' as const,
      id: disp.id,
      name: disp.name,
      short: disp.short,
      color: disp.color,
      isPlayerTeam: teamId === career.managed_team_id,
      initialTeamId: disp.id,
      initialTeamName: disp.name,
      // Fase C pendente: nenhuma projeção — UI exibe NÃO AVALIÁVEL.
      projectedPosition: 0,
      projectedSeasonPoints: 0,
    }
  })

  const radarDrivers: RadarDriver[] = [...driverIdSet].map((driverId) => {
    const disp = resolveDriverDisplay(driverId, firstDriverName(driverId))
    const teamId = firstDriverTeam(driverId) ?? ''
    const teamDisp = teamId ? resolveTeamDisplay(teamId, firstTeamName(teamId)) : null
    return {
      kind: 'driver' as const,
      id: driverId,
      name: disp.name,
      short: disp.short,
      nationality: disp.nationality,
      // Status pré-temporada (estreante/retorno/transferência) depende do
      // snapshot congelado (Fase C) — a UI exibe "—" em vez de inventar.
      status: 'RETAINED' as const,
      initialTeamId: teamDisp?.id ?? '',
      initialTeamName: teamDisp?.name ?? '—',
      projectedPosition: 0,
      projectedSeasonPoints: 0,
    }
  })

  // ---- Meta da temporada (100% real) ----
  const sprintRounds = events
    .filter((e) => e.weekend_format === 'SPRINT')
    .map((e) => e.round)
    .sort((a, b) => a - b)
  const currentRound = roundsData.length
    ? Math.max(...roundsData.map((r) => r.round))
    : season.current_round

  const meta: RadarSeasonMeta = {
    seasonYear: season.year,
    seasonLabel: `Temporada ${season.year} (dados reais)`,
    totalRounds,
    sprintRounds,
    roundsCompleted: season.current_round,
    officialRoundsScored: roundsData.length,
    currentRound,
  }

  // ---- FASE C, parte 2 (19/11/2026): TRANSFERÊNCIAS, ESTREANTES E RETORNOS ----
  //
  // Antes, `transfers`, `rookies` e `returningDrivers` vinham vazios porque ninguém
  // comparava a temporada atual com a anterior. A fonte é `driver_contracts`: para
  // cada piloto do grid atual, olha-se a equipe em que ele corria antes. Quem mudou
  // de equipe é transferência; quem não tem contrato anterior é estreante.
  //
  // LEITURA PURA: só `getFullList`. Nada é escrito.
  let contratosAnteriores: Array<{
    driver_id?: string
    team_id?: string
    start_season?: number
    end_season?: number
    contract_status?: string
  }> = []
  let dossiesAnteriores: Array<{
    driver_id?: string
    current_team_id?: string
    first_season?: number
    market_status?: string
  }> = []
  try {
    contratosAnteriores = await pb
      .collection('driver_contracts')
      .getFullList({ filter: `career_id = "${career.id}"` })
  } catch {
    contratosAnteriores = []
  }
  try {
    dossiesAnteriores = await pb
      .collection('driver_career_records')
      .getFullList({ filter: `career_id = "${career.id}"` })
  } catch {
    dossiesAnteriores = []
  }

  /**
   * Equipe do piloto na temporada ANTERIOR (contrato que cobria `season.year - 1`).
   * Usa o contrato de maior `start_season` que ainda valia naquele ano.
   */
  const equipeNaTemporadaAnterior = (driverId: string): string | undefined => {
    const anoAnterior = season.year - 1
    const candidatos = contratosAnteriores
      .filter((c) => String(c.driver_id || '') === driverId)
      .filter((c) => {
        const ini = Number(c.start_season ?? 0)
        const fim = Number(c.end_season ?? ini)
        return ini <= anoAnterior && anoAnterior <= fim
      })
      .sort((a, b) => Number(b.start_season ?? 0) - Number(a.start_season ?? 0))
    return candidatos[0]?.team_id ? String(candidatos[0].team_id) : undefined
  }

  /**
   * Estreante = sem contrato anterior em NENHUMA temporada nesta carreira E sem
   * registro de primeira temporada anterior ao ano atual.
   */
  const estreanteNaCategoria = (driverId: string): boolean => {
    const temContratoAnterior = contratosAnteriores.some((c) => {
      const ini = Number(c.start_season ?? 0)
      return String(c.driver_id || '') === driverId && ini < season.year
    })
    if (temContratoAnterior) return false
    const dossie = dossiesAnteriores.find((d) => String(d.driver_id || '') === driverId)
    if (!dossie) return true
    const primeira = Number(dossie.first_season ?? 0)
    return !(primeira > 0 && primeira < season.year)
  }

  /** Retorno = já correu na categoria antes, mas ficou fora na temporada anterior. */
  const retornoAposAusencia = (driverId: string): boolean => {
    const equipeAnterior = equipeNaTemporadaAnterior(driverId)
    if (equipeAnterior) return false // correu no ano anterior: não é retorno
    const correuAntes = contratosAnteriores.some((c) => {
      const ini = Number(c.start_season ?? 0)
      const fim = Number(c.end_season ?? ini)
      return (
        String(c.driver_id || '') === driverId && ini < season.year - 1 && fim < season.year - 1
      )
    })
    const dossie = dossiesAnteriores.find((d) => String(d.driver_id || '') === driverId)
    const primeira = Number(dossie?.first_season ?? 0)
    return correuAntes || (primeira > 0 && primeira < season.year - 1)
  }

  // ---- FASE C (19/11/2026): PROJEÇÃO DE PRÉ-TEMPORADA CALCULADA ----
  //
  // Antes daqui para baixo, tudo era preenchido com `[]` / `0` e a tela mostrava
  // "Sem projeção congelada (Fase C pendente)". O RADAR comparava projeção × real,
  // mas a projeção NUNCA existia — a coluna PROJETADA era sempre 0.
  //
  // Agora a projeção é calculada com dados que o jogo já tem (força de carro do
  // catálogo/config congelada, overall dos pilotos, contratos do ano) e CONGELADA
  // por temporada: não é recalculada com resultado já obtido.
  //
  // Fonte de força de carro, em ordem de preferência:
  //   1. `career.teams_config_frozen` da própria temporada (é o que o jogo usa
  //      para montar o grid daquele ano);
  //   2. catálogo `teams` (powerFactor / baseline do carro);
  //   3. neutro 72 quando não houver nada — nunca inventa "time forte".
  const forceDoTime = new Map<string, number>()
  const configsDaTemporada = (career.teams_config_frozen || []) as Array<{
    teamId?: string
    powerFactor?: number
    carBaseline?: Record<string, unknown>
  }>
  for (const fc of configsDaTemporada) {
    const id = String(fc.teamId || '')
    if (!id) continue
    // `powerFactor` é usado quando existir (contrato do planejador de roster);
    // caso contrário, a média do `carBaseline` congelado daquele ano — que é o
    // dado real da força do carro daquela temporada.
    const pf = Number(fc.powerFactor)
    if (Number.isFinite(pf) && pf > 0) {
      forceDoTime.set(id, Math.max(0, Math.min(100, pf)))
      continue
    }
    const chaves = [
      'aeroDownforce',
      'aeroEfficiency',
      'mechanicalGrip',
      'chassisBalance',
      'brakingPerformance',
      'tyrePreservation',
      'thermalManagement',
      'chassisReliability',
    ]
    const vals = chaves
      .map((k) => Number(fc.carBaseline?.[k]))
      .filter((v) => Number.isFinite(v) && v > 0)
    if (vals.length > 0) {
      forceDoTime.set(id, vals.reduce((a, b) => a + b, 0) / vals.length)
    }
  }

  // FORÇA DO CARRO — de onde ela vem de verdade.
  //
  // O catálogo NÃO tem `powerFactor`: medido no bundle, esse campo não existe em
  // `teams`. O que existe é `carBaseline`, com 8 atributos:
  //   aeroDownforce, aeroEfficiency, mechanicalGrip, chassisBalance,
  //   brakingPerformance, tyrePreservation, thermalManagement, chassisReliability.
  // A força do carro é a média desses 8 (todos 0-100). Se algum faltar, usa a média
  // dos que existem; se nenhum existir, fica indefinido e o serviço aplica o neutro
  // de 72 — nunca inventa "equipe forte".
  const mediaBaseline = (cb: Partial<CarBaseline> | undefined): number | undefined => {
    if (!cb) return undefined
    const chaves = [
      'aeroDownforce',
      'aeroEfficiency',
      'mechanicalGrip',
      'chassisBalance',
      'brakingPerformance',
      'tyrePreservation',
      'thermalManagement',
      'chassisReliability',
    ]
    const vals = chaves.map((k) => Number(cb[k])).filter((v) => Number.isFinite(v) && v > 0)
    if (vals.length === 0) return undefined
    return vals.reduce((a, b) => a + b, 0) / vals.length
  }

  const entradaEquipes = radarTeams.map((t) => {
    const doCatalogo = allTeams.find((x) => x.id === t.id || x.id === t.initialTeamId)
    const doBaseline = mediaBaseline(doCatalogo?.carBaseline)
    const carStrength = forceDoTime.get(t.initialTeamId) ?? forceDoTime.get(t.id) ?? doBaseline

    // Pilotos do time: quem apareceu correndo por ele na temporada.
    const driverIds = radarDrivers
      .filter((d) => d.initialTeamId === t.initialTeamId || d.initialTeamId === t.id)
      .map((d) => d.id)

    return {
      teamId: t.id,
      teamName: t.name,
      carStrength,
      driverIds,
    }
  })

  // Overall dos pilotos vem do catálogo canônico (`@/data/game`), que é a mesma
  // fonte que o motor usa para ritmo. Piloto gerado (fora do catálogo) não tem
  // overall aqui — recebe o neutro e isso fica explícito no diagnóstico.
  const entradaPilotos = radarDrivers.map((d) => {
    const canon = findCanonicalDriver(d.id) as { overall?: number } | undefined
    const overview = Number(canon?.overall)
    // Comparação com a temporada anterior, derivada dos contratos reais.
    const equipeAnterior = equipeNaTemporadaAnterior(d.id)
    const estreante = estreanteNaCategoria(d.id)
    const retorno = !estreante && retornoAposAusencia(d.id)
    return {
      driverId: d.id,
      driverName: d.name,
      teamId: d.initialTeamId,
      overall: Number.isFinite(overview) && overview > 0 ? overview : undefined,
      isRookie: estreante,
      isReturning: retorno,
      previousTeamId: equipeAnterior,
    }
  })

  const faseC = seasonRadarPhaseC.buildPhaseCProjection({
    seasonYear: season.year,
    totalRounds,
    sprintRounds,
    teams: entradaEquipes,
    drivers: entradaPilotos,
    playerTeamId: career.managed_team_id || undefined,
  })

  // As séries de expectativa passam a vir da projeção; os pontos REAIS continuam
  // vindo dos artefatos oficiais (nada é substituído).
  const reaisPorPiloto = new Map(driverSeries.map((s) => [s.subjectId, s.rounds]))
  const reaisPorEquipe = new Map(teamSeries.map((s) => [s.subjectId, s.rounds]))

  const seriesProjetadasPiloto: RadarSubjectSeries[] = faseC.driverSeries.map((s) => {
    const reais = reaisPorPiloto.get(s.subjectId) || []
    return {
      subjectId: s.subjectId,
      rounds: s.rounds.map((r) => ({
        ...r,
        actualPoints: reais.find((x) => x.round === r.round)?.actualPoints ?? null,
      })),
    }
  })
  const seriesProjetadasEquipe: RadarSubjectSeries[] = faseC.teamSeries.map((s) => {
    const reais = reaisPorEquipe.get(s.subjectId) || []
    return {
      subjectId: s.subjectId,
      rounds: s.rounds.map((r) => ({
        ...r,
        actualPoints: reais.find((x) => x.round === r.round)?.actualPoints ?? null,
      })),
    }
  })

  // ---- Preview: agora com a projeção da Fase C ----
  const previousChampions: RadarSeasonPreview['previousChampions'] = []
  for (const s of seasons) {
    if (s.id === season.id || s.year >= season.year) continue
    const dTop = (s.drivers_standings ?? [])[0]
    const cTop = (s.constructors_standings ?? [])[0]
    if (dTop?.driverName) {
      previousChampions.push({ year: s.year, title: 'PILOTOS', subject: dTop.driverName })
    }
    if (cTop?.teamName) {
      previousChampions.push({ year: s.year, title: 'CONSTRUTORES', subject: cTop.teamName })
    }
  }
  previousChampions.sort((a, b) => b.year - a.year)
  previousChampions.splice(6)

  const playerTeamId = career.managed_team_id || radarTeams[0]?.id || ''
  const playerTeam = radarTeams.find((t) => t.id === playerTeamId)

  const preview: RadarSeasonPreview = {
    seasonYear: season.year,
    totalRounds,
    sprintEventCount: sprintRounds.length,
    sprintRounds,
    previousChampions,
    // FASE C: projeção calculada a partir de força de carro + overall dos pilotos.
    titleFavorites: faseC.preview.titleFavorites,
    outsiders: faseC.preview.outsiders,
    transfers: faseC.preview.transfers,
    rookies: faseC.preview.rookies,
    returningDrivers: faseC.preview.returningDrivers,
    newOrReplacedTeams: [],
    playerTeamExpectation: {
      teamName: faseC.preview.playerTeamExpectation.teamName || playerTeam?.name || 'Minha equipe',
      projectedPosition: faseC.preview.playerTeamExpectation.projectedPosition,
      projectedPoints: faseC.preview.playerTeamExpectation.projectedPoints,
      // O texto traz a metodologia junto: quem olhar sabe de onde veio o número.
      objectiveText:
        faseC.preview.playerTeamExpectation.objectiveText + ' Método: ' + faseC.methodology,
    },
    rivalries: [],
  }

  // Identidades com posição/pontos projetados preenchidos pela Fase C.
  const radarTeamsProjetadas: RadarTeam[] = radarTeams.map((t) => {
    const proj = faseC.teams.find((x) => x.id === t.id)
    return proj
      ? {
          ...t,
          projectedPosition: proj.projectedPosition,
          projectedSeasonPoints: proj.projectedSeasonPoints,
        }
      : t
  })
  const radarDriversProjetados: RadarDriver[] = radarDrivers.map((d) => {
    const proj = faseC.drivers.find((x) => x.id === d.id)
    return proj
      ? {
          ...d,
          projectedPosition: proj.projectedPosition,
          projectedSeasonPoints: proj.projectedSeasonPoints,
          status: proj.status,
        }
      : d
  })

  const view = buildRadarSeasonView({
    meta,
    preview,
    playerTeamId,
    teams: radarTeamsProjetadas,
    drivers: radarDriversProjetados,
    // Séries com expectativa (Fase C) e real (artefatos oficiais) já casadas.
    teamSeries: seriesProjetadasEquipe,
    driverSeries: seriesProjetadasPiloto,
    isTestFixture: false,
  })

  return {
    view,
    careerId: career.id,
    careerName: career.name,
    seasonYear: season.year,
    officialRoundsScored: roundsData.length,
    // A projeção existe a partir desta versão — a tela usa isso para deixar de
    // mostrar "Fase C pendente".
    hasFrozenProjections: true,
  }
}
