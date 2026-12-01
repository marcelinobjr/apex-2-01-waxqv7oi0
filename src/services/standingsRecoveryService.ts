// src/services/standingsRecoveryService.ts
// STANDINGS-RECOVERY-01 (30/11/2026) — RECUPERAÇÃO da pendência de Mundial.
//
// PROBLEMA MEDIDO (HOMOLOG-01, GP da Austrália)
// ---------------------------------------------
// No fechamento da rodada, a reconstrução do Mundial falhou com
// "Too Many Requests". O fechamento fez o correto: RECONCILIAR — preservou a
// tabela anterior e gravou a pendência em
// `season_events.results.standingsReconcilePending`.
//
// O que NÃO existia era como sair desse estado: a pendência ficava registrada
// e ninguém a reprocessava. A tabela ficava defasada até a próxima rodada.
//
// O QUE ESTE SERVIÇO FAZ
// ----------------------
// Tenta de novo a MESMA reconstrução (não repete o fechamento da corrida):
//   - lê os artefatos homologados já gravados;
//   - usa o MESMO acumulador (`rebuildSeasonStandingsFromOfficialResults`);
//   - usa a MESMA autoridade de decisão (`decidirFechamento`);
//   - grava os Mundiais SOMENTE quando a decisão é SUBSTITUIR;
//   - limpa a pendência SOMENTE após persistência confirmada por releitura.
//
// O que ele NUNCA faz: premiação, receita, despesa, desgaste, recibo, avanço de
// rodada ou qualquer efeito financeiro. Ele só reescreve as duas colunas de
// classificação da temporada — que é exatamente o que o fechamento faria.
//
// Idempotência: o acumulador parte do zero pelos artefatos e recalcula. Rodar
// duas vezes produz o mesmo resultado; não soma por cima. Há uma segunda defesa
// aqui — se a classificação já calculada for idêntica à gravada, nada é escrito.

import pb from '@/lib/pocketbase/client'
import { comRetry } from '@/lib/pbRetry'
import { careerService, type CareerRecord } from './career'
import {
  rebuildSeasonStandingsFromOfficialResults,
  type StandingsAccumResult,
} from './seasonStandingsAccumulator'
import type { SeasonRecord } from './teamManagement'
import { buildClosingContext, decidirFechamento } from './closingContext'

export interface RecuperacaoResultado {
  /** Houve pendência para tratar? */
  tentou: boolean
  /** Por que não tentou / o que aconteceu, em linguagem curta. */
  motivo: string
  /** Classificação foi reescrita nesta chamada? */
  aplicou: boolean
  /** A pendência foi removida do evento? */
  limpouPendencia: boolean
  /** Pilotos e construtores gravados, para conferência. */
  drivers: number
  constructors: number
  /** Total de pontos do Mundial de pilotos após a operação. */
  totalPontos: number
}

const VAZIO: RecuperacaoResultado = {
  tentou: false,
  motivo: 'sem pendência de classificação',
  aplicou: false,
  limpouPendencia: false,
  drivers: 0,
  constructors: 0,
  totalPontos: 0,
}

type Pendencia = {
  decision?: string
  reason?: string
  pending?: string[]
  at?: string
}

function lerResults(raw: unknown): Record<string, unknown> {
  if (!raw) return {}
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  return typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
}

/** Soma de pontos de uma tabela, tolerante a formato. */
function somaPontos(tabela: unknown): number {
  if (!Array.isArray(tabela)) return 0
  return tabela.reduce((acc, linha) => {
    const p = Number((linha as { points?: unknown })?.points) || 0
    return acc + p
  }, 0)
}

/** Compara duas tabelas por driverId/teamId + pontos, para não reescrever igual. */
function mesmaTabela(a: unknown, b: unknown): boolean {
  if (!Array.isArray(a) || !Array.isArray(b)) return false
  if (a.length !== b.length) return false
  const chave = (x: Record<string, unknown>) =>
    String(x.driverId ?? x.teamId ?? '') + ':' + (Number(x.points) || 0)
  const sa = a.map((x) => chave(x as Record<string, unknown>)).sort()
  const sb = b.map((x) => chave(x as Record<string, unknown>)).sort()
  return sa.every((v, i) => v === sb[i])
}

/**
 * Procura a pendência de classificação em qualquer evento da temporada.
 * Devolve o evento (para limpar depois) e a pendência legível.
 */
async function acharPendencia(
  seasonId: string,
): Promise<{ eventoId: string; results: Record<string, unknown>; pendencia: Pendencia } | null> {
  const eventos = await comRetry(
    () =>
      pb.collection('season_events').getFullList({
        filter: `season_id = "${seasonId}"`,
        sort: '-round',
      }),
    { rotulo: 'standings-recovery:achar-pendencia' },
  )

  for (const ev of eventos) {
    const results = lerResults((ev as { results?: unknown }).results)
    const pend = results.standingsReconcilePending as Pendencia | undefined
    if (pend && typeof pend === 'object') {
      return { eventoId: String((ev as { id: string }).id), results, pendencia: pend }
    }
  }
  return null
}

/**
 * Reprocessa a reconstrução do Mundial se houver pendência.
 *
 * Seguro para chamar em toda abertura de tela: sem pendência, retorna na hora.
 */
export async function recuperarClassificacaoPendente(
  careerId: string,
): Promise<RecuperacaoResultado> {
  const career = (await careerService.getCareerById(careerId)) as CareerRecord | null
  if (!career) return { ...VAZIO, motivo: 'carreira não encontrada' }

  const season = await comRetry(
    () =>
      pb
        .collection('seasons')
        .getFirstListItem(`career_id = "${careerId}" && status = "IN_PROGRESS"`, {
          sort: '-year',
        }),
    { rotulo: 'standings-recovery:season' },
  ).catch(() => null)

  if (!season) return { ...VAZIO, motivo: 'temporada em andamento não encontrada' }

  const seasonId = String((season as { id: string }).id)
  const pend = await acharPendencia(seasonId)
  if (!pend) return VAZIO

  const upToRound =
    Number((pend.pendencia as { round?: unknown }).round) ||
    Number((season as { current_round?: unknown }).current_round) ||
    0

  // Contexto de fechamento: MESMA função usada pelo fechamento real.
  const ctx = buildClosingContext({
    career,
    season: season as unknown as { id: string; year: number },
    currentEvent: { round: upToRound },
    championshipId: 'F1',
  })

  let rebuilt: StandingsAccumResult
  try {
    // Mesmo acumulador, mesmas opções do fechamento — agora com a leitura de
    // eventos protegida por nova tentativa (STANDINGS-RETRY-01).
    rebuilt = await rebuildSeasonStandingsFromOfficialResults(
      careerId,
      season as unknown as Pick<
        SeasonRecord,
        'id' | 'year' | 'drivers_standings' | 'constructors_standings'
      >,
      {
        championshipId: ctx.championshipId,
        calendar: ctx.calendar,
        upToRound: ctx.upToRound,
      },
    )
  } catch (err) {
    // Esgotou as tentativas: preserva o que está gravado e MANTÉM a pendência.
    return {
      ...VAZIO,
      tentou: true,
      motivo: `reconstrução ainda falhou: ${String((err as Error)?.message || err)}`,
      drivers: Array.isArray((season as { drivers_standings?: unknown[] }).drivers_standings)
        ? ((season as { drivers_standings?: unknown[] }).drivers_standings || []).length
        : 0,
    }
  }

  const decisao = decidirFechamento({ rebuilt })

  // Só SUBSTITUIR grava. RECONCILIAR/RECUSAR preservam e mantêm a pendência.
  if (decisao.tipo !== 'SUBSTITUIR') {
    return {
      ...VAZIO,
      tentou: true,
      motivo: `reconstrução não autorizada a substituir (${decisao.tipo}): ${decisao.motivo}`,
      drivers: rebuilt.driversStandings?.length || 0,
      constructors: rebuilt.constructorsStandings?.length || 0,
      totalPontos: somaPontos(rebuilt.driversStandings),
    }
  }

  const gravadoDrivers = (season as { drivers_standings?: unknown }).drivers_standings
  const gravadoConstructors = (season as { constructors_standings?: unknown })
    .constructors_standings

  // Defesa contra reescrita inútil: se já é idêntico, não escreve nada.
  const igual =
    mesmaTabela(gravadoDrivers, rebuilt.driversStandings) &&
    mesmaTabela(gravadoConstructors, rebuilt.constructorsStandings)

  if (!igual) {
    await comRetry(
      () =>
        pb.collection('seasons').update(seasonId, {
          drivers_standings: rebuilt.driversStandings,
          constructors_standings: rebuilt.constructorsStandings,
        }),
      { rotulo: 'standings-recovery:gravar' },
    )
  }

  // CONFIRMAÇÃO POR RELEITURA antes de mexer na pendência.
  const conferido = await comRetry(() => pb.collection('seasons').getOne(seasonId), {
    rotulo: 'standings-recovery:conferir',
  })
  const okDrivers = mesmaTabela(
    (conferido as { drivers_standings?: unknown }).drivers_standings,
    rebuilt.driversStandings,
  )
  const okConstructors = mesmaTabela(
    (conferido as { constructors_standings?: unknown }).constructors_standings,
    rebuilt.constructorsStandings,
  )

  if (!okDrivers || !okConstructors) {
    // Persistiu diferente do calculado: NÃO limpa a pendência.
    return {
      tentou: true,
      aplicou: false,
      limpouPendencia: false,
      motivo: 'gravação não confirmada na releitura — pendência mantida',
      drivers: rebuilt.driversStandings?.length || 0,
      constructors: rebuilt.constructorsStandings?.length || 0,
      totalPontos: somaPontos(rebuilt.driversStandings),
    }
  }

  // Só agora: limpar a pendência do evento.
  const semPendencia = { ...pend.results }
  delete semPendencia.standingsReconcilePending
  await comRetry(
    () =>
      pb.collection('season_events').update(pend.eventoId, {
        results: semPendencia,
      }),
    { rotulo: 'standings-recovery:limpar-pendencia' },
  )

  return {
    tentou: true,
    aplicou: !igual,
    limpouPendencia: true,
    motivo: 'classificação reconstruída e persistência confirmada',
    drivers: rebuilt.driversStandings?.length || 0,
    constructors: rebuilt.constructorsStandings?.length || 0,
    totalPontos: somaPontos(rebuilt.driversStandings),
  }
}

export const standingsRecoveryService = { recuperarClassificacaoPendente }
export default standingsRecoveryService
