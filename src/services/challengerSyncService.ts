/**
 * challengerSyncService — processamento AUTOMÁTICO das provas da Challenger
 * (ENTREGA-04, item 3)
 *
 * REGRA DO PROPRIETÁRIO: as provas da Challenger precisam ser processadas
 * conforme a temporada da F1 avança, SEM depender de o jogador abrir a página da
 * categoria. Se a única forma de a Challenger andar fosse abrir a tela, a
 * categoria ficaria congelada até alguém clicar — e o histórico viria com
 * buracos.
 *
 * ONDE ELE É CHAMADO
 * ------------------
 * Nos dois caminhos de fechamento de etapa da F1, em `teamManagement`:
 *   - `closeWeekend` (simulação/homologação normal, quando a etapa coroa);
 *   - `advanceNextRound` (re-simulação de etapa já fechada).
 *
 * Os dois pontos passam a chamar `syncAfterF1Round`, que:
 *   1. lê o estado da Challenger;
 *   2. calcula quais provas já podem ocorrer (`f1Round` já concluída);
 *   3. simula só as que faltam, gravando o resultado;
 *   4. grava tudo de uma vez no ledger.
 *
 * IDEMPOTÊNCIA
 * ------------
 * Prova que já tem resultado NUNCA é re-simulada. Chamar duas vezes para a mesma
 * etapa não duplica nada: a segunda chamada encontra tudo feito e devolve 0.
 *
 * NUNCA DERRUBA A ETAPA DA F1
 * ---------------------------
 * Toda entrada aqui é envolvida em try/catch pelo chamador. Um problema na
 * Challenger não pode impedir o fechamento de uma etapa da F1 — a F1 é o
 * campeonato principal, e o jogador está no meio de uma temporada.
 */

import { careerService, type CareerRecord, type ContractsLedger } from '@/services/career'
import {
  readChallengerState,
  simulatePendingRounds,
  saveChallengerState,
  computeChallengerStandings,
  type ChallengerState,
  type ChallengerSeasonArchive,
} from '@/services/challengerService'

/**
 * Etapa mais avançada JÁ CONCLUÍDA na F1.
 *
 * `seasons.current_round` é a etapa em disputa (ou a próxima, quando a anterior
 * acabou de ser homologada). A última CONCLUÍDA é a anterior — exceto quando a
 * temporada já está COMPLETED, caso em que todas foram.
 */
export function lastCompletedF1Round(season: {
  current_round?: number
  total_rounds?: number
  status?: string
}): number {
  const total = Number(season.total_rounds) || 0
  if (season.status === 'COMPLETED') return total
  const atual = Number(season.current_round) || 0
  return Math.max(0, atual - 1)
}

/**
 * Sincroniza a Challenger com o avanço da F1.
 *
 * Devolve quantas provas foram simuladas nesta chamada (0 = nada a fazer).
 * Nunca lança por conta própria: o chamador decide o que fazer com o erro.
 */
export async function syncAfterF1Round(params: {
  career: CareerRecord
  season: { current_round?: number; total_rounds?: number; status?: string }
  seasonYear?: number
}): Promise<{ simuladas: number; totalProvas: number }> {
  const estado = await careerService.getCareerState(params.career.id)
  const challenger = readChallengerState(estado)

  // Carreira sem Challenger: nada a fazer, e isso é normal.
  if (!challenger) return { simuladas: 0, totalProvas: 0 }

  const f1RoundFinished = lastCompletedF1Round(params.season)
  if (f1RoundFinished <= 0) return { simuladas: 0, totalProvas: challenger.f1Rounds.length }

  const ano = params.seasonYear || params.career.current_year || params.career.initial_year

  const { challenger: atualizado, simuladas } = simulatePendingRounds({
    career: params.career,
    challenger,
    f1RoundFinished,
    seasonYear: ano,
  })

  if (simuladas === 0) {
    return { simuladas: 0, totalProvas: atualizado.f1Rounds.length }
  }

  await saveChallengerState({ careerId: params.career.id, challenger: atualizado })
  console.info(
    `[CHALLENGER-SYNC] ${simuladas} prova(s) processada(s) até a etapa ${f1RoundFinished} da F1 ` +
      `(${atualizado.results.length}/${atualizado.f1Rounds.length} na temporada ${ano}).`,
  )
  return { simuladas, totalProvas: atualizado.f1Rounds.length }
}

/* ------------------------------------------------------------------ */
/* Virada de temporada                                                 */
/* ------------------------------------------------------------------ */

/**
 * Fecha a temporada da Challenger: congela o histórico e prepara a seguinte.
 *
 * O QUE É PRESERVADO (exigência do proprietário)
 * ---------------------------------------------
 *   - Histórico: a temporada encerrada vai INTEIRA para `seasons[]` —
 *     classificação final, campeões e todas as provas. Nada é apagado.
 *   - Contratos: `teams` (escalação) é copiada para a temporada nova sem
 *     alteração. A Challenger não mexe em contrato: quem cuida disso é
 *     `driverMarketService` / `driverContracts`, que não são tocados aqui.
 *   - Resultados e estatísticas: `results` da temporada nova começa vazio, e a
 *     anterior continua legível em `seasons[]`.
 *
 * IDEMPOTÊNCIA: se a última temporada arquivada já é este ano, devolve o estado
 * como está — fechar duas vezes não arquiva duas vezes.
 */
export function rolloverChallengerSeason(params: {
  challenger: ChallengerState
  closedSeasonYear: number
  nextSeasonYear: number
  totalF1Rounds: number
}): { challenger: ChallengerState; arquivada: boolean } {
  const { challenger, closedSeasonYear, nextSeasonYear, totalF1Rounds } = params

  const seasons = challenger.seasons || []
  const jaArquivada = seasons.some((s) => s.seasonYear === closedSeasonYear)
  if (jaArquivada) {
    return { challenger, arquivada: false }
  }

  // Só arquiva a classificação que realmente existir. Temporada sem prova
  // fechada gera arquivo com listas vazias — não inventamos campeão.
  const tabelas = computeChallengerStandings(challenger)

  const arquivo: ChallengerSeasonArchive = {
    seasonYear: closedSeasonYear,
    drivers: tabelas.drivers.map((d) => ({
      id: d.id,
      name: d.name,
      points: d.points,
      wins: d.wins,
      podiums: d.podiums,
    })),
    constructors: tabelas.constructors.map((c) => ({
      id: c.id,
      name: c.name,
      points: c.points,
      wins: c.wins,
      podiums: c.podiums,
    })),
    results: challenger.results,
    driversChampionId: tabelas.drivers[0]?.id ?? null,
    constructorsChampionId: tabelas.constructors[0]?.id ?? null,
    fechadaEm: new Date().toISOString(),
  }

  const agora = new Date().toISOString()
  return {
    challenger: {
      // Escalação preservada: os mesmos pilotos, os mesmos motores.
      teams: challenger.teams,
      f1Rounds: recomputeF1Rounds(totalF1Rounds),
      results: [],
      scoring: challenger.scoring,
      seasons: [...seasons, arquivo],
      createdAt: agora,
      updatedAt: agora,
    },
    arquivada: true,
  }
}

/** Recalcula as etapas pares para o calendário de uma temporada com N etapas. */
function recomputeF1Rounds(totalF1Rounds: number): number[] {
  const out: number[] = []
  for (let r = 2; r <= totalF1Rounds; r += 2) out.push(r)
  return out
}

/**
 * Tira da Challenger uma equipe que subiu para a F1.
 *
 * Uma equipe não pode correr nos dois campeonatos. Quando o jogador decide
 * promover uma equipe da Challenger (pelo modal de substituição já existente),
 * ela precisa sair do grid da Challenger na temporada seguinte.
 *
 * Função pura: devolve o estado novo, sem gravar.
 */
export function removePromotedTeam(
  challenger: ChallengerState,
  promotedTeamId: string,
): { challenger: ChallengerState; removida: boolean } {
  if (!promotedTeamId) return { challenger, removida: false }
  const existe = challenger.teams.some((t) => t.teamId === promotedTeamId)
  if (!existe) return { challenger, removida: false }

  const f1Rounds = challenger.f1Rounds
  return {
    challenger: {
      ...challenger,
      teams: challenger.teams.filter((t) => t.teamId !== promotedTeamId),
      // O calendário não muda: a prova continua na etapa par; só há uma equipe
      // a menos no grid. Recalcular as etapas criaria buraco no histórico.
      f1Rounds,
      updatedAt: new Date().toISOString(),
    },
    removida: true,
  }
}

/**
 * Virada completa, a partir da carreira: fecha e grava.
 * Chamado no fechamento de temporada da F1.
 */
export async function rolloverAfterF1Season(params: {
  career: CareerRecord
  closedSeasonYear: number
  totalF1Rounds: number
}): Promise<{ arquivada: boolean; promovida: string | null }> {
  const estado = await careerService.getCareerState(params.career.id)
  const challenger = readChallengerState(estado)
  if (!challenger) return { arquivada: false, promovida: null }

  // EFEITIVAÇÃO DA SUBSTITUIÇÃO (item 2)
  // ------------------------------------
  // A decisão do jogador já foi gravada pelo `seasonTeamReplacementService`
  // (recibo TEAM_REPLACEMENT_DECISION). Aqui só LEMOS essa decisão e aplicamos
  // o efeito na Challenger: a equipe promovida sai do grid dela.
  let promovida: string | null = null
  let challengerAjustada = challenger
  try {
    const { seasonTeamReplacementService } = await import('@/services/seasonTeamReplacementService')
    const decisao = await seasonTeamReplacementService.getPersistedDecision(
      params.career.id,
      params.closedSeasonYear,
    )
    if (decisao?.decision === 'REPLACE_TEAM' && decisao.incomingTeamId) {
      const res = removePromotedTeam(challengerAjustada, decisao.incomingTeamId)
      if (res.removida) {
        challengerAjustada = res.challenger
        promovida = decisao.incomingTeamId
      }
    }
  } catch (decErr) {
    console.warn('[CHALLENGER-PROMOTION] decisão de substituição indisponível:', decErr)
  }

  const { challenger: novo, arquivada } = rolloverChallengerSeason({
    challenger: challengerAjustada,
    closedSeasonYear: params.closedSeasonYear,
    nextSeasonYear: params.closedSeasonYear + 1,
    totalF1Rounds: params.totalF1Rounds,
  })

  if (!arquivada && !promovida) return { arquivada: false, promovida: null }

  // Quando a temporada já estava arquivada mas houve promoção, ainda precisamos
  // gravar a saída da equipe. `novo` nesse caso é o próprio estado ajustado.
  const estadoFinal = arquivada ? novo : challengerAjustada

  // Grava preservando o resto do ledger (mesmo cuidado do saveChallengerState).
  const ledgerAtual = (estado?.contracts_ledger || {}) as ContractsLedger
  await careerService.updateCareerState(params.career.id, {
    contracts_ledger: {
      ...ledgerAtual,
      challengerState: { ...estadoFinal, updatedAt: new Date().toISOString() },
    } as never,
  })

  const arquivo = estadoFinal.seasons?.[estadoFinal.seasons.length - 1]
  console.info(
    `[CHALLENGER-ROLLOVER] temporada ${params.closedSeasonYear} arquivada ` +
      `(campeão de pilotos: ${arquivo?.driversChampionId || 'sem provas'})` +
      (promovida ? ` · equipe promovida à F1: ${promovida}` : ''),
  )
  return { arquivada, promovida }
}
