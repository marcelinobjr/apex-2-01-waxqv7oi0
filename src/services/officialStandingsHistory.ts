// OFFICIAL-RESULT-HISTORY-01 — Quadro "Após Rodada N" do OfficialResultPage.
//
// POR QUÊ EXISTE
// --------------
// O quadro usava `season.drivers_standings` / `constructors_standings` — o estado
// ATUAL da temporada. Quando o usuário reabre o resultado oficial de uma rodada
// antiga, o quadro mostrava o Mundial de HOJE com o título "Após Rodada N",
// misturando épocas.
//
// O QUE FAZ
// ---------
// Reconstrói o Mundial COMO ESTAVA ao fim da rodada N, somando SOMENTE os eventos
// oficiais (homologatedResult HOMOLOGATED) com round <= N, usando o agregador
// canônico `aggregateSeasonStandingsFromOfficialArtifacts` (mesma fonte de verdade
// do fechamento). É leitura de visualização: nada é persistido aqui.
//
// GRUPO A (29/11/2026): incorporado do APEX 2.0 sem alteração de lógica. As
// dependências (`AggregationResolvers`, `StandingsAccumResult`,
// `aggregateSeasonStandingsFromOfficialArtifacts`) existem e são compatíveis no 2.01.

import type { SeasonEventRecord } from './teamManagement'
import type {
  OfficialSeasonEventArtifact,
  AggregationResolvers,
  StandingsAccumResult,
} from './seasonStandingsAccumulator'
import { aggregateSeasonStandingsFromOfficialArtifacts } from './seasonStandingsAccumulator'

/**
 * Resolvedores de VISUALIZAÇÃO: aceitam o nome gravado no resultado homologado
 * da rodada sem resolver identidade canônica (isso exigiria consultas extras e
 * o quadro é somente-leitura — o nome homologado É a verdade daquela rodada).
 */
const viewResolvers: AggregationResolvers = {
  driverName: (_id, persisted) => persisted || 'Piloto',
  teamName: (_id, persisted) => persisted || 'Equipe',
  teamCode: (_id, persisted) => persisted || '',
  isIdLikeOrEmpty: () => false,
  isTeamEligibleForSeason: () => true,
}

/**
 * Reconstrói o Mundial como estava ao fim de `upToRound`, a partir do histórico
 * homologado dos eventos já carregados (sem consultas extras ao banco).
 */
export function computeOfficialStandingsUpToRound(
  allEvents: Pick<SeasonEventRecord, 'id' | 'round' | 'track_name' | 'status' | 'results'>[],
  seasonId: string,
  upToRound: number,
): StandingsAccumResult {
  const homologated = allEvents
    .filter((ev) => ev.round <= upToRound)
    .filter((ev) => ev.results?.homologatedResult?.status === 'HOMOLOGATED')

  const artifacts: OfficialSeasonEventArtifact[] = homologated.map((ev) => ({
    eventId: ev.id,
    round: ev.round,
    trackName: ev.track_name,
    status: ev.status,
    results: ev.results as OfficialSeasonEventArtifact['results'],
  }))

  // Cada evento homologado conta como rodada oficial: é exatamente o recorte
  // "até a rodada aberta" — nada além dele entra no quadro.
  const officialRounds = new Set<number>(homologated.map((ev) => ev.round))

  return aggregateSeasonStandingsFromOfficialArtifacts(artifacts, {
    seasonId,
    officialRounds,
    trustedEventIds: artifacts.map((a) => a.eventId),
    resolvers: viewResolvers,
  })
}
