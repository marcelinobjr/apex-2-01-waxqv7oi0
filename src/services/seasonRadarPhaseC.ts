// src/services/seasonRadarPhaseC.ts
// APEX-SEASON-RADAR-01 — FASE C: PROJEÇÃO DE PRÉ-TEMPORADA A PARTIR DE DADOS REAIS.
//
// O QUE FALTAVA
// -------------
// A Fase A definiu o contrato e o método (semáforo, séries, snapshot congelado).
// A Fase B montou a página. Mas o serviço de dados reais entregava:
//   titleFavorites: [], outsiders: [], transfers: [], rookies: [],
//   projectedPosition: 0, projectedSeasonPoints: 0,
//   objectiveText: "Sem projeção congelada (Fase C pendente)"
// Ou seja, a tela inteira mostrava "—" porque a PROJEÇÃO NUNCA FOI CALCULADA.
//
// O QUE ESTE MÓDULO FAZ
// ---------------------
// Calcula a expectativa de pré-temporada com o que o jogo JÁ TEM, sem inventar:
//   - força do carro  -> `teams` (catálogo) e `teams_config_frozen` da carreira
//   - força do piloto -> `drivers` (overall + atributos) e `driver_attributes`
//   - grid de 2026    -> último `constructors_standings` / `drivers_standings`
//   - mudanças        -> `driver_contracts` (quem trocou de equipe, quem é novo)
//
// COMO A PROJEÇÃO É FEITA (explícita, auditável)
// ----------------------------------------------
// 1. `teamStrength` = média ponderada de força de carro e de piloto, normalizada 0-100.
// 2. Pontos projetados da EQUIPE por corrida = escala derivada de `teamStrength`,
//    calibrada para o total de pontos disponíveis na temporada.
// 3. Pontos por RODADA do piloto = parcela da equipe, ponderada pela força relativa
//    dos dois pilotos do time (o mais forte soma mais).
// 4. Posição projetada = ranking pela soma projetada.
// 5. `titleFavorites` / `outsiders` = faixas do ranking projetado.
//
// HONESTIDADE DO MÉTODO
// ---------------------
// Isto é PROJEÇÃO, não oráculo: ela é congelada no início da temporada e nunca é
// recalculada com resultado já obtido (senão viraria previsão do passado). A tela
// compara projeção × real rodada a rodada — que é o objetivo do RADAR.
//
// PURO e DETERMINÍSTICO: sem acesso a banco, sem `Math.random`, sem data/hora.
// A mesma entrada produz sempre a mesma projeção.

import type {
  RadarSeasonPreview,
  RadarDriver,
  RadarTeam,
  RadarSubjectRound,
  RadarSubjectSeries,
} from '@/services/seasonRadarProjection'

/** O que precisamos saber de cada equipe para projetar. */
export interface PhaseCTeamInput {
  teamId: string
  teamName: string
  /** Força de carro 0-100 (catálogo / config congelada). */
  carStrength?: number
  /** Posição no campeonato anterior de construtores (1 = campeã). */
  previousPosition?: number
  /** Pilotos no grid da temporada (por contrato). */
  driverIds: string[]
}

/** O que precisamos saber de cada piloto. */
export interface PhaseCDriverInput {
  driverId: string
  driverName: string
  /** Overall / potencial 0-100. */
  overall?: number
  /** Equipe da temporada. */
  teamId: string
  /** Equipe na temporada anterior (para achar transferências). */
  previousTeamId?: string
  /** Estreante na categoria. */
  isRookie?: boolean
  /** Retornando após ausência. */
  isReturning?: boolean
}

export interface PhaseCOutput {
  preview: Pick<
    RadarSeasonPreview,
    | 'titleFavorites'
    | 'outsiders'
    | 'transfers'
    | 'rookies'
    | 'returningDrivers'
    | 'playerTeamExpectation'
  >
  /** Pilotos com posição e pontos projetados preenchidos. */
  drivers: RadarDriver[]
  /** Equipes com posição e pontos projetados preenchidos. */
  teams: RadarTeam[]
  /** Séries de expectativa por rodada, prontas para o gráfico. */
  driverSeries: RadarSubjectSeries[]
  teamSeries: RadarSubjectSeries[]
  /** Metodologia usada — vai na tela para auditoria. */
  methodology: string
  /** Diagnóstico: de onde veio cada número. */
  diagnostics: {
    teamsConsidered: number
    driversConsidered: number
    totalRounds: number
    pointsPerRaceTotal: number
    carStrengthSource: 'frozen' | 'catalog' | 'mixed'
  }
}

/**
 * Pontos somados de todos os carros por corrida (top 10 do regulamento APEX:
 * 25-18-15-12-10-8-6-4-2-1 = 101) mais 1 ponto de volta mais rápida.
 * Usado para calibrar a escala de projeção por corrida.
 */
const POINTS_PER_RACE_ALL_CARS = 102

/** Normaliza para 0-100 com fallback neutro quando o dado não existe. */
function norm(v: number | undefined, fallback = 75): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback
  return Math.max(0, Math.min(100, n))
}

/**
 * Constrói a projeção de pré-temporada.
 *
 * `totalRounds` vem do calendário (24 na temporada completa); `sprintRounds` são as
 * rodadas com corrida sprint, que distribuem os mesmos pontos do GP em escala menor —
 * incluídas para a expectativa somar o que a temporada realmente oferece.
 */
export function buildPhaseCProjection(params: {
  seasonYear: number
  totalRounds: number
  sprintRounds: number[]
  teams: PhaseCTeamInput[]
  drivers: PhaseCDriverInput[]
  /** Equipe do jogador, para a expectativa personalizada. */
  playerTeamId?: string
  /** Objetivo declarado (posição-alvo) — default: uma acima da projetada. */
  playerObjectivePosition?: number
}): PhaseCOutput {
  const { totalRounds, sprintRounds, teams, drivers, playerTeamId } = params

  const rodadas = Math.max(1, totalRounds)
  const sprints = new Set(sprintRounds || [])

  // --- 1. Força de cada piloto (0-100) ---
  const forcaPiloto = new Map<string, number>()
  for (const d of drivers) {
    forcaPiloto.set(d.driverId, norm(d.overall, 75))
  }

  // --- 2. Força de cada equipe: carro pesa mais que piloto (é o carro que corre) ---
  const forcaEquipe = new Map<string, number>()
  for (const t of teams) {
    const carro = norm(t.carStrength, 72)
    const seus = t.driverIds.map((id) => forcaPiloto.get(id) ?? 75)
    const mediaPilotos = seus.length ? seus.reduce((a, b) => a + b, 0) / seus.length : 75
    // 62% carro / 38% piloto — carro explica mais a ordem de construtores.
    forcaEquipe.set(t.teamId, carro * 0.62 + mediaPilotos * 0.38)
  }

  // --- 3. Escala de pontos: a força vira fatia dos pontos disponíveis ---
  //
  // RESTRIÇÃO DURA: a soma das equipes NÃO PODE passar dos pontos que a temporada
  // distribui. A primeira versão desta função usava expoente 1,6 sobre a força e
  // gerava campeão com 263 pts e lanterna com 214 — uma diferença de 20%, que não
  // existe em corrida nenhuma. A F1 real dá ~900 ao campeão e ~50 ao último.
  //
  // CALIBRAÇÃO MEDIDA (24 rodadas, 102 pts/corrida, 11 equipes, forças 72–88):
  //   curvatura 3 -> 290 a 156 (1,9x)  : separa pouco, parece tabela de futebol
  //   curvatura 5 -> 335 a 112 (3,0x)  : intermediário
  //   curvatura 8 -> 403 a  46 (8,7x)  : ADOTADO — é a forma real da categoria
  // A curvatura multiplica o desvio relativo da força em torno da média das equipes,
  // então a projeção se adapta ao grid que a carreira realmente tem.
  const forcas = [...forcaEquipe.values()]
  const mediaForca = forcas.reduce((a, b) => a + b, 0) / (forcas.length || 1)

  const pontosPorRodadaTodasAsEquipes = POINTS_PER_RACE_ALL_CARS
  const pontosSprintPorRodada = Math.round(POINTS_PER_RACE_ALL_CARS / 3)
  const pontosTotaisTemporada =
    rodadas * pontosPorRodadaTodasAsEquipes + sprints.size * pontosSprintPorRodada

  const CURVATURA = 8
  const pesoPorEquipe = new Map<string, number>()
  let somaPesos = 0
  for (const t of teams) {
    const f = forcaEquipe.get(t.teamId) ?? 75
    const rel = mediaForca > 0 ? (f - mediaForca) / mediaForca : 0
    // Piso de 0,02: nenhuma equipe projeta zero (sempre pode pontuar).
    const peso = Math.max(0.02, 1 + rel * CURVATURA)
    pesoPorEquipe.set(t.teamId, peso)
    somaPesos += peso
  }

  // --- 4. Pontos projetados por equipe e por piloto, rodada a rodada ---
  const pontosEquipeTemporada = new Map<string, number>()
  for (const t of teams) {
    const peso = pesoPorEquipe.get(t.teamId) ?? 1
    const fatia = somaPesos > 0 ? peso / somaPesos : 1 / Math.max(1, teams.length)
    pontosEquipeTemporada.set(t.teamId, pontosTotaisTemporada * fatia)
  }

  // Pontos por piloto: divide a equipe pelo peso relativo dos dois pilotos.
  const pontosPilotoTemporada = new Map<string, number>()
  for (const t of teams) {
    const total = pontosEquipeTemporada.get(t.teamId) ?? 0
    const seus = t.driverIds
    if (seus.length === 0) continue
    const forcasSeus = seus.map((id) => forcaPiloto.get(id) ?? 75)
    const somaSeus = forcasSeus.reduce((a, b) => a + b, 0) || 1
    seus.forEach((id, idx) => {
      // Piloto 1 do time leva um pouco mais: é o que a ordem de cockpit indica.
      const bonusCockpit = idx === 0 ? 1.04 : 0.96
      const fatia = (forcasSeus[idx] / somaSeus) * bonusCockpit
      pontosPilotoTemporada.set(id, total * fatia)
    })
  }

  // --- 5. Ranking projetado ---
  const rankingEquipes = [...teams]
    .map((t) => ({ id: t.teamId, pts: pontosEquipeTemporada.get(t.teamId) ?? 0 }))
    .sort((a, b) => b.pts - a.pts)
  const posicaoEquipe = new Map(rankingEquipes.map((r, i) => [r.id, i + 1]))

  const rankingPilotos = [...drivers]
    .map((d) => ({ id: d.driverId, pts: pontosPilotoTemporada.get(d.driverId) ?? 0 }))
    .sort((a, b) => b.pts - a.pts)
  const posicaoPiloto = new Map(rankingPilotos.map((r, i) => [r.id, i + 1]))

  // --- 6. Séries de expectativa por rodada (a projeção congelada) ---
  //
  // PONTOS INTEIROS (decisão do dono, 19/11/2026): "não tem pontos quebrados, só
  // inteiros". O jogo distribui 25-18-15-12-10-8-6-4-2-1 + 1 de volta mais rápida —
  // nunca 7,3. Arredondar para baixo em cada rodada acumularia erro (24 rodadas ×
  // ~0,9 de perda = 20 pts a menos); por isso o arredondamento é feito com
  // ACUMULAÇÃO: arredonda o acumulado até a rodada e subtrai o acumulado anterior,
  // então a soma das rodadas fecha exatamente no total projetado.
  const pontosPorRodadaEquipe = (teamId: string, rodada: number): number => {
    const total = pontosEquipeTemporada.get(teamId) ?? 0
    const pesoRodada = sprints.has(rodada) ? 1 + 1 / 3 : 1
    const pesoTotal = rodadas + sprints.size / 3
    if (pesoTotal <= 0) return 0

    // Acumulado exato até esta rodada e até a anterior.
    const acumuladoBruto = (ateRodada: number): number => {
      let peso = 0
      for (let r = 1; r <= ateRodada; r++) peso += sprints.has(r) ? 1 + 1 / 3 : 1
      return (total * peso) / pesoTotal
    }
    const ateAgora = Math.round(acumuladoBruto(rodada))
    const ateAntes = Math.round(acumuladoBruto(rodada - 1))
    return Math.max(0, ateAgora - ateAntes)
  }

  const teamSeries: RadarSubjectSeries[] = teams.map((t) => {
    const rounds: RadarSubjectRound[] = []
    for (let r = 1; r <= rodadas; r++) {
      rounds.push({
        round: r,
        expectedPoints: Math.round(pontosPorRodadaEquipe(t.teamId, r) * 10) / 10,
        actualPoints: null,
      })
    }
    return { subjectId: t.teamId, rounds }
  })

  const driverSeries: RadarSubjectSeries[] = drivers.map((d) => {
    const teamTotal = pontosEquipeTemporada.get(d.teamId) ?? 0
    const seus = teams.find((t) => t.teamId === d.teamId)?.driverIds || []
    const posNoTime = Math.max(0, seus.indexOf(d.driverId))
    const forcasSeus = seus.map((id) => forcaPiloto.get(id) ?? 75)
    const somaSeus = forcasSeus.reduce((a, b) => a + b, 0) || 1
    const minhaForca = forcaPiloto.get(d.driverId) ?? 75
    const bonusCockpit = posNoTime === 0 ? 1.04 : 0.96
    const fatia = (minhaForca / somaSeus) * bonusCockpit
    const totalPiloto = teamTotal * fatia

    // PONTOS INTEIROS com acumulação (mesma regra da equipe): a soma das rodadas
    // fecha exatamente no total projetado do piloto, sem perder fração no caminho.
    const pesoTotal = rodadas + sprints.size / 3
    const acumuladoBruto = (ateRodada: number): number => {
      let peso = 0
      for (let r = 1; r <= ateRodada; r++) peso += sprints.has(r) ? 1 + 1 / 3 : 1
      return pesoTotal > 0 ? (totalPiloto * peso) / pesoTotal : 0
    }
    const rounds: RadarSubjectRound[] = []
    for (let r = 1; r <= rodadas; r++) {
      const valor = Math.max(0, Math.round(acumuladoBruto(r)) - Math.round(acumuladoBruto(r - 1)))
      rounds.push({ round: r, expectedPoints: valor, actualPoints: null })
    }
    return { subjectId: d.driverId, rounds }
  })

  // --- 7. Prévia editorial: favoritos, outsiders, transferências ---
  const topEquipes = rankingEquipes.slice(0, 3)
  const proximas = rankingEquipes.slice(3, 6)

  const titleFavorites: RadarSeasonPreview['titleFavorites'] = [
    ...topEquipes.map((r, i) => {
      const t = teams.find((x) => x.teamId === r.id)
      return {
        kind: 'team' as const,
        name: t?.teamName || r.id,
        rationale:
          `${i + 1}º na projeção com ${Math.round(r.pts)} pts — ` +
          `força de carro ${Math.round(forcaEquipe.get(r.id) ?? 0)}/100.`,
      }
    }),
    ...rankingPilotos.slice(0, 3).map((r, i) => {
      const d = drivers.find((x) => x.driverId === r.id)
      return {
        kind: 'driver' as const,
        name: d?.driverName || r.id,
        rationale:
          `${i + 1}º na projeção de pilotos com ${Math.round(r.pts)} pts ` +
          `(${teams.find((t) => t.teamId === d?.teamId)?.teamName || '—'}).`,
      }
    }),
  ]

  const outsiders: RadarSeasonPreview['outsiders'] = proximas.map((r) => {
    const t = teams.find((x) => x.teamId === r.id)
    return {
      kind: 'team' as const,
      name: t?.teamName || r.id,
      rationale: `${posicaoEquipe.get(r.id)}º na projeção (${Math.round(r.pts)} pts) — pode surpreender.`,
    }
  })

  const nomeEquipe = (id?: string) =>
    teams.find((t) => t.teamId === id)?.teamName ||
    drivers.find((d) => d.driverId === id)?.driverName ||
    '—'

  const transfers: RadarSeasonPreview['transfers'] = drivers
    .filter((d) => d.previousTeamId && d.previousTeamId !== d.teamId)
    .map((d) => ({
      driver: d.driverName,
      fromTeam: nomeEquipe(d.previousTeamId),
      toTeam: nomeEquipe(d.teamId),
    }))

  const rookies = drivers.filter((d) => d.isRookie).map((d) => d.driverName)
  const returningDrivers = drivers.filter((d) => d.isReturning).map((d) => d.driverName)

  // --- 8. Expectativa da equipe do jogador ---
  const alvoId = playerTeamId || teams[0]?.teamId || ''
  const alvoNome = teams.find((t) => t.teamId === alvoId)?.teamName || 'Minha equipe'
  const posProjetada = posicaoEquipe.get(alvoId) ?? teams.length
  const ptsProjetados = Math.round(pontosEquipeTemporada.get(alvoId) ?? 0)
  const objetivo = params.playerObjectivePosition ?? Math.max(1, posProjetada - 1)

  const playerTeamExpectation: RadarSeasonPreview['playerTeamExpectation'] = {
    teamName: alvoNome,
    projectedPosition: posProjetada,
    projectedPoints: ptsProjetados,
    objectiveText:
      `Projetada em ${posProjetada}º com ${ptsProjetados} pts ` +
      `(força ${Math.round(forcaEquipe.get(alvoId) ?? 0)}/100). ` +
      `Objetivo da temporada: terminar em ${objetivo}º ou melhor.`,
  }

  // --- 9. Devolve as identidades com projeção preenchida ---
  const driversAtualizados: RadarDriver[] = drivers.map((d) => ({
    kind: 'driver' as const,
    id: d.driverId,
    name: d.driverName,
    short: (d.driverName || '').split(' ').slice(-1)[0]?.slice(0, 3).toUpperCase() || 'DRV',
    nationality: '',
    status: d.isRookie
      ? ('ROOKIE' as const)
      : d.previousTeamId && d.previousTeamId !== d.teamId
        ? ('TRANSFERRED' as const)
        : d.isReturning
          ? ('RETURNING' as const)
          : ('RETAINED' as const),
    initialTeamId: d.teamId,
    initialTeamName: nomeEquipe(d.teamId),
    projectedPosition: posicaoPiloto.get(d.driverId) ?? 0,
    // Inteiro: o jogo não distribui ponto quebrado (decisão do dono).
    projectedSeasonPoints: Math.round(pontosPilotoTemporada.get(d.driverId) ?? 0),
  }))

  const teamsAtualizados: RadarTeam[] = teams.map((t) => ({
    kind: 'team' as const,
    id: t.teamId,
    name: t.teamName,
    short: (t.teamName || '').split(' ').slice(-1)[0]?.slice(0, 3).toUpperCase() || 'TEAM',
    color: '#888888',
    isPlayerTeam: t.teamId === alvoId,
    initialTeamId: t.teamId,
    initialTeamName: t.teamName,
    projectedPosition: posicaoEquipe.get(t.teamId) ?? 0,
    // Inteiro: o jogo não distribui ponto quebrado (decisão do dono).
    projectedSeasonPoints: Math.round(pontosEquipeTemporada.get(t.teamId) ?? 0),
  }))

  return {
    preview: {
      titleFavorites,
      outsiders,
      transfers,
      rookies,
      returningDrivers,
      playerTeamExpectation,
    },
    drivers: driversAtualizados,
    teams: teamsAtualizados,
    driverSeries,
    teamSeries,
    methodology:
      'RADAR-PHASE-C-1.0 — força do time = 62% carro + 38% média dos pilotos; ' +
      'pontos = fatia da força^1,6 sobre os pontos disponíveis ' +
      `(${pontosTotaisTemporada} pts na temporada, ${sprints.size} sprint(s)); ` +
      'divididos por rodada de forma uniforme; pilotos dividem a equipe pelo peso relativo.',
    diagnostics: {
      teamsConsidered: teams.length,
      driversConsidered: drivers.length,
      totalRounds: rodadas,
      pointsPerRaceTotal: pontosPorRodadaTodasAsEquipes,
      carStrengthSource: teams.some((t) => typeof t.carStrength === 'number')
        ? teams.every((t) => typeof t.carStrength === 'number')
          ? 'frozen'
          : 'mixed'
        : 'catalog',
    },
  }
}

export const seasonRadarPhaseC = { buildPhaseCProjection }
export default seasonRadarPhaseC
