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
//
// STANDINGS-NAME-RESOLVE-01 (28/12/2026) — O QUADRO MOSTRAVA "Piloto" NO LUGAR DO NOME
// ----------------------------------------------------------------------------------
// PEDIDO DO DONO, com print: "o que aconteceu com o nome dos pilotos no resultado oficial?"
//
// MEDIDO no resultado da R7 (Canadá): as 22 linhas de `homologatedResult.classification`
// têm nome preenchido (Russell, Pérez, Albon...) e o quadro mostrava "Piloto" nos 22.
//
// POR QUE: o acumulador NÃO repassa o nome da classificação do GP — ele chama
// `accumulateDriver(..., persistedName, ...)` com `entry.driverName || ''` na RACE
// (uma das duas chamadas, a da Sprint, passa '' fixo). O resolvedor de VISUALIZAÇÃO
// aqui era `persisted || 'Piloto'`, então com nome vazio a tabela inteira virava
// "Piloto". O nome nunca era perdido no banco: era trocado por um rótulo genérico aqui.
//
// A CORREÇÃO resolve o nome pelo catálogo canônico quando o persistido vem vazio,
// e só cai em rótulo neutro se o piloto não existir no catálogo (novato gerado,
// por exemplo). Nada é inventado: é o mesmo `findCanonicalDriver` que as outras
// telas já usam.

import type { SeasonEventRecord } from './teamManagement'
import type {
  OfficialSeasonEventArtifact,
  AggregationResolvers,
  StandingsAccumResult,
} from './seasonStandingsAccumulator'
import { aggregateSeasonStandingsFromOfficialArtifacts } from './seasonStandingsAccumulator'
import { findCanonicalDriver } from '@/data/game'

/**
 * Resolvedores de VISUALIZAÇÃO do quadro "Após Rodada N".
 *
 * A regra, na ordem: nome persistido no artefato homologado → catálogo canônico
 * pelo `driverId` → rótulo neutro. O nome persistido continua sendo a primeira
 * escolha (é a verdade daquela rodada); o catálogo é o resgate quando ele vem
 * vazio, que era o caso real da R7.
 */
const viewResolvers: AggregationResolvers = {
  driverName: (driverId, persisted) => {
    const doArtefato = String(persisted || '').trim()
    if (doArtefato && !/^(pil|drv|driver|gen)_\d+$/i.test(doArtefato)) return doArtefato
    const canon = findCanonicalDriver(driverId)
    if (canon?.nome) return canon.nome
    return doArtefato || 'Piloto'
  },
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
