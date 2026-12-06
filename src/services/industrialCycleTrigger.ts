// APEX 2.01 — Engenharia V2, Etapa E3-B2-B: GATILHO DO CICLO INDUSTRIAL
// NO ENCERRAMENTO OFICIAL DOS GPs.
//
// Onde entra: logo após a persistência do resultado homologado
// (RESULT-AUTHORITY-01) e do recibo oficial (RACE_OFFICIAL / RACE_TERMINATED)
// em teamManagement.ts — ou seja, DEPOIS que season_events já está com
// status COMPLETED + results.homologatedResult no banco. O servidor é quem
// comprova a homologação (industrial_orders.js, E3-A3-R1); este módulo só
// AVISA o backend de que o encerramento acabou de ser concluído.
//
// Garantias:
// - NUNCA lança e NUNCA bloqueia o fechamento esportivo: toda falha vira
//   console.warn e pendência persistida (localStorage) para reprocessamento.
// - O servidor (process-cycle) é transacional e idempotente por
//   carreira+equipe+temporada+GP (índice único de industrial_cycle_receipts):
//   repetir a chamada devolve o recibo original — nunca duplica capacidade,
//   progresso, unidades físicas ou lançamentos financeiros.
// - GATE: antes de qualquer chamada, consulta a rota de ativação. Com
//   INDUSTRIAL_ORDERS_ENABLED=false a chamada é simplesmente omitida —
//   encerramento, treinos, classificação, Sprint e salvamentos intermediários
//   não geram recibo, despesa nem qualquer efeito industrial.
// - A fabricação emergencial NÃO participa deste gatilho (ela já é CONCLUÍDA
//   na própria rota /emergency, na autorização).
// - Pendências: se o process-cycle falhar (rede, queda de conexão), o GP fica
//   registrado como pendência industrial da carreira e é reprocessado no
//   próximo gatilho bem-sucedido — a capacidade devida ao GP não se perde,
//   porque o servidor só aceita o ciclo de um evento oficialmente encerrado
//   (evidência persistida em season_events, que sobrevive a recarregamento).
import pb from '@/lib/pocketbase/client'

const PENDING_PREFIX = 'apex_industrial_pending_'

interface IndustrialPendingEntry {
  season_year: number
  gp_id: string
  since: string
}

function readPending(careerId: string): IndustrialPendingEntry[] {
  try {
    const raw = localStorage.getItem(PENDING_PREFIX + careerId)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(parsed) ? (parsed as IndustrialPendingEntry[]) : []
  } catch {
    return []
  }
}

function writePending(careerId: string, entries: IndustrialPendingEntry[]) {
  try {
    if (entries.length === 0) localStorage.removeItem(PENDING_PREFIX + careerId)
    else localStorage.setItem(PENDING_PREFIX + careerId, JSON.stringify(entries))
  } catch {
    // armazenamento indisponível: segue sem pendência local
  }
}

async function industrialEnabled(): Promise<boolean> {
  try {
    const res = await pb.send<{ ok?: boolean; enabled?: boolean }>(
      '/backend/v1/engineering/industrial-orders/activation',
      { method: 'GET' },
    )
    return res?.enabled === true
  } catch {
    // rota indisponível = comportamento conservador do legado: nada a fazer.
    return false
  }
}

async function callProcessCycle(
  careerId: string,
  teamId: string,
  seasonYear: number,
  gpId: string,
) {
  await pb.send('/backend/v1/engineering/industrial-orders/process-cycle', {
    method: 'POST',
    body: {
      career_id: careerId,
      team_id: teamId,
      season_year: seasonYear,
      gp_id: gpId,
    },
  })
}

/**
 * Dispara o ciclo industrial do GP oficialmente encerrado.
 * Chamado SEMPRE depois da persistência do recibo oficial do fechamento
 * (RACE_OFFICIAL em advanceNextRound; RACE_TERMINATED em
 * terminateAndHomologateSuspendedRound). Fire-and-forget: nunca propaga erro.
 */
export function triggerIndustrialCycleAfterOfficialClose(params: {
  careerId: string
  teamId: string
  seasonYear: number
  round: number
}): void {
  const { careerId, teamId, seasonYear, round } = params
  if (!careerId || !teamId || !Number.isFinite(seasonYear) || seasonYear <= 0) return
  if (!Number.isInteger(round) || round <= 0) return
  const gpId = `R${round}`

  void (async () => {
    try {
      if (!(await industrialEnabled())) return // gates desativados: nenhum efeito

      // 1. Reprocessa pendências anteriores da carreira (GP anterior cujo
      //    processamento falhou). Idempotência do servidor garante que uma
      //    repetição devolve o recibo original sem novo consumo.
      let pending = readPending(careerId)
      const stillPending: IndustrialPendingEntry[] = []
      for (const entry of pending) {
        try {
          await callProcessCycle(careerId, teamId, entry.season_year, entry.gp_id)
        } catch (retryErr) {
          console.warn(
            `[IND-CYCLE-TRIGGER] Pendência industrial mantida (${entry.gp_id}):`,
            retryErr,
          )
          stillPending.push(entry)
        }
      }

      // 2. Ciclo do GP recém-encerrado.
      try {
        await callProcessCycle(careerId, teamId, seasonYear, gpId)
      } catch (cycleErr) {
        console.warn(
          `[IND-CYCLE-TRIGGER] Falha ao processar o ciclo industrial do GP ${gpId} ` +
            '— resultado esportivo preservado; pendência registrada para reprocessamento:',
          cycleErr,
        )
        const jáListada = stillPending.some((p) => p.gp_id === gpId && p.season_year === seasonYear)
        if (!jáListada) {
          stillPending.push({
            season_year: seasonYear,
            gp_id: gp_idParam(gpId),
            since: new Date().toISOString(),
          })
        }
      }

      writePending(careerId, stillPending)
    } catch (outerErr) {
      // O gatilho jamais derruba o fechamento esportivo já homologado.
      console.warn('[IND-CYCLE-TRIGGER] falha inesperada no gatilho industrial:', outerErr)
    }
  })()
}

// gpId já chega normalizado ("R<n>") — mantido como função para clareza da chave.
function gp_idParam(gpId: string): string {
  return gpId
}
