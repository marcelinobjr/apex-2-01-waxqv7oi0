// APEX 2.01 — Engenharia V2, Etapa E3-B2-B-R2B.2: GATILHO DO CICLO INDUSTRIAL
// NO ENCERRAMENTO OFICIAL DOS GPs.
//
// Onde entra: logo após a persistência do resultado homologado
// (RESULT-AUTHORITY-01) e do recibo oficial (RACE_OFFICIAL / RACE_TERMINATED)
// em teamManagement.ts — ou seja, DEPOIS que season_events já está com
// status COMPLETED + results.homologatedResult no banco. O servidor é quem
// comprova a homologação (industrial_orders.js, E3-A3-R1); este módulo só
// AVISA o backend de que o encerramento acabou de ser concluído.
//
// R2B.2 — SEM LOCALSTORAGE: o servidor é a AUTORIDADE da recuperação. O job
// PocketBase industrial_cycle_recovery.js (cronAdd, 1 minuto) identifica os
// ciclos pendentes diretamente dos registros persistidos
// (industrial_event_close_evidence, industrial_activation_marks,
// industrial_cycle_receipts, season_events) e os processa via núcleo
// compartilhado processIndustrialCycle — sem navegador, sem sessão de jogador
// e sem depender de requisição HTTP. Este gatilho é APENAS uma NOTIFICAÇÃO
// best-effort para antecipar o ciclo do GP recém-encerrado: o jogador pode
// fechar o navegador, trocar de computador ou ficar offline sem perder a
// capacidade devida — o job do servidor completa o ciclo do mesmo jeito.
// Nenhuma pendência é mais rastreada localmente: não existe mais estado em
// localStorage neste módulo (nem em teamManagement.ts).
//
// Garantias:
// - NUNCA lança e NUNCA bloqueia o fechamento esportivo: toda falha vira
//   console.warn — a recuperação é responsabilidade do servidor.
// - O servidor (process-cycle) é transacional e idempotente por
//   carreira+equipe+temporada+GP (índice único de industrial_cycle_receipts):
//   repetir a chamada devolve o recibo original — nunca duplica capacidade,
//   progresso, unidades físicas ou lançamentos financeiros. O job e este
//   gatilho disputam o mesmo ciclo sem risco de processamento duplo.
// - GATE: antes de qualquer chamada, consulta a rota de ativação. Com
//   INDUSTRIAL_ORDERS_ENABLED=false a chamada é simplesmente omitida —
//   encerramento, treinos, classificação, Sprint e salvamentos intermediários
//   não geram recibo, despesa nem qualquer efeito industrial.
// - A fabricação emergencial NÃO participa deste gatilho (ela já é CONCLUÍDA
//   na própria rota /emergency, na autorização).
import pb from '@/lib/pocketbase/client'

async function industrialEnabled(): Promise<boolean> {
  try {
    const res = await pb.send<{ ok?: boolean; enabled?: boolean }>(
      '/backend/v1/engineering/industrial-orders/activation',
      { method: 'GET' },
    )
    return res?.enabled === true
  } catch {
    // rota indisponível = comportamento conservador do legado: nada a fazer;
    // o job server-side cobre a recuperação de qualquer pendência.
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
 * Notifica o backend do ciclo industrial do GP oficialmente encerrado.
 * Chamado SEMPRE depois da persistência do recibo oficial do fechamento
 * (RACE_OFFICIAL em advanceNextRound; RACE_TERMINATED em
 * terminateAndHomologateSuspendedRound). Fire-and-forget: nunca propaga erro.
 * Best-effort: se falhar, o job server-side de recuperação (1 min) processa
 * o ciclo pendente — o fechamento esportivo jamais é afetado.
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

      // Ciclo do GP recém-encerrado — apenas antecipação: o servidor, via job,
      // garante o processamento mesmo sem esta chamada.
      try {
        await callProcessCycle(careerId, teamId, seasonYear, gpId)
      } catch (cycleErr) {
        // Sem pendência local: o job server-side de recuperação identifica o
        // ciclo pendente pelos registros persistidos e o processa em ≤1 min.
        console.warn(
          `[IND-CYCLE-TRIGGER] Falha ao processar o ciclo industrial do GP ${gpId} ` +
            '— resultado esportivo preservado; recuperação automática do servidor assume:',
          cycleErr,
        )
      }
    } catch (outerErr) {
      // O gatilho jamais derruba o fechamento esportivo já homologado.
      console.warn('[IND-CYCLE-TRIGGER] falha inesperada no gatilho industrial:', outerErr)
    }
  })()
}
