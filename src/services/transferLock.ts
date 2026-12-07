/**
 * APEX 2.01 — REGRA ÚNICA DE TRAVA DE TRANSFERÊNCIA NO GP (TRANSFER-LOCK-01)
 *
 * DECISÃO DO DONO (07/12/2026), textual:
 *   1) "desde o primeiro treino"  → a trava começa no TL1, não na classificação.
 *   2) "só no gp seguinte"        → quem assina durante o fim de semana só pode
 *                                    subir no carro no GP SEGUINTE.
 *
 * PROBLEMA QUE ESTA REGRA RESOLVE
 * "um piloto qualifica e não corre": o piloto é contratado/transferido com o
 * fim de semana já em andamento, e a escalação usada na corrida deixa de ser a
 * que qualificou — produzindo inconsistência entre a classificação e o grid.
 *
 * ESTADO ANTES DESTA REGRA (medido por leitura do código, não por relatório):
 * - `isSessionLocked()` / `hasBlockingSeasonEvent()` JÁ existiam e já
 *   implementavam exatamente esta semântica (bloqueia a partir do TL1, permite
 *   SCHEDULED/GRID limpo), MAS eram usadas APENAS em `/commissioner/swap`.
 * - `POST /market/sign`, `POST /market/terminate` e `midSeasonContractWindow`
 *   NÃO tinham guarda alguma: zero ocorrências de `hasBlockingSeasonEvent`,
 *   `weekendProgress` ou `currentStage` nesses arquivos.
 * - Pior: `aiDriverMarketService` e o mercado de meio de temporada assinam por
 *   `createContractRecordDirectly`, que grava DIRETO em `driver_contracts` e
 *   NUNCA passa por `/market/sign`. Travar só as rotas deixaria a IA livre.
 * - Ou seja: a brecha não era a AUSÊNCIA da regra, era a regra existir num
 *   caminho só. Consertar um caminho faria o sintoma voltar por outro.
 *
 * ONDE A TRAVA VALE DE FATO
 * O contrato nasce na coleção `driver_contracts` em QUALQUER caminho, então o
 * ponto comum é o hook de coleção `pocketbase/hooks/transfer_lock.js`
 * (onRecordCreateRequest + onRecordUpdateRequest). Este módulo é a leitura de
 * cliente: mesmos eventos, mesma semântica, para a UI dar prévia legível.
 *
 * O QUE **NÃO** É BLOQUEADO (decisão explícita, para não quebrar corrida)
 * - Substituição por LESÃO durante o fim de semana: `injuryLineupService` não
 *   passa por `/market/sign` (verificado: nenhuma ocorrência), então o piloto
 *   lesionado continua sendo substituído — é indisponibilidade física, não
 *   transferência. Bloquear isso travaria corridas reais.
 * - Contrato FUTURE (temporada seguinte), RESERVE e ACADEMY: não alteram quem
 *   corre neste GP.
 * - Renovação/assinatura FORA do fim de semana: sem restrição.
 */

import type { SwapStateLike } from '@/services/commissionerSwapCore'
import { hasBlockingSeasonEvent } from '@/services/commissionerSwapCore'

/** Nome canônico do bloqueio, usado em UI, logs e recibos. */
export const TRANSFER_LOCK_CODE = 'TRANSFER_LOCKED_WEEKEND'

/**
 * Rotas do servidor onde a trava vale. Fonte única de verdade: se uma rota de
 * contratação nova aparecer, ela entra aqui — senão nasce com a brecha.
 */
export const TRANSFER_LOCK_ENFORCED_IN = [
  'POST /backend/v1/market/sign',
  'POST /backend/v1/market/terminate',
  'POST /backend/v1/commissioner/swap',
  'hook driver_contracts (create/update) — cobre IA e mercado interno',
] as const

export type TransferLockRoute = (typeof TRANSFER_LOCK_ENFORCED_IN)[number]

/**
 * Rotas/caminhos deliberadamente FORA da trava, com o motivo. Documentado no
 * código para que a ausência seja uma decisão visível, não um esquecimento.
 */
export const TRANSFER_LOCK_EXEMPT = [
  {
    route: 'POST /backend/v1/market/propose',
    why: 'Proposta não altera escalação — só intenção de contratar.',
  },
  {
    route: 'POST /backend/v1/market/apply-season-transition',
    why: 'Transição de temporada ocorre entre campeonatos, sem GP em andamento.',
  },
  {
    route: 'injuryLineupService (substituição por lesão)',
    why: 'Lesão é indisponibilidade física; não passa por /market/sign e precisa funcionar durante o GP.',
  },
] as const

export interface TransferLockVerdict {
  /** true = transferência BLOQUEADA neste momento. */
  locked: boolean
  /** Código estável para UI/telemetria. */
  code: typeof TRANSFER_LOCK_CODE | null
  /** Mensagem pronta em pt-BR, com a consequência decidida pelo dono. */
  message: string | null
  /** Etapa/rodada detectada (R5, interactiveSessionState, status…) — para log. */
  stage: string | null
}

/**
 * Avalia a trava a partir dos eventos da temporada corrente.
 *
 * Puro: não faz I/O, não lê store, não depende de data do sistema. A mesma
 * entrada produz sempre o mesmo veredito — o que permite testá-la sem rede.
 *
 * A mensagem já carrega a decisão "só no GP seguinte": o jogador não fica sem
 * saber o que acontece se insistir.
 */
export function evaluateTransferLock(
  events: SwapStateLike['session_events'] | null | undefined,
): TransferLockVerdict {
  const scan = hasBlockingSeasonEvent(events)

  if (!scan.blocked) {
    return { locked: false, code: null, message: null, stage: null }
  }

  // ATENÇÃO — CONTRATO REAL DE `roundHint` (medido em commissionerSwapCore.ts):
  // o campo é SOBRECARREGADO e carrega três coisas diferentes:
  //   a) o NÚMERO DA RODADA (String(wp.round)) quando o weekendProgress existe;
  //   b) o MARCADOR 'RESULTS_MALFORMADOS' / 'FECHAMENTO_INCOMPLETO';
  //   c) o NOME DA CHAVE de sessão ('interactiveSessionState', 'weekendProgress'…)
  //     quando o bloqueio veio dessas chaves.
  // Ler roundHint como "etapa" (TL1/Q1…) exibiria "(5)" como se fosse sessão —
  // foi um defeito meu, pego pelo teste. Aqui cada caso é tratado pelo que é.
  const hint = scan.roundHint ? String(scan.roundHint) : ''

  if (hint === 'RESULTS_MALFORMADOS') {
    // Estado corrompido: bloqueia por segurança, com mensagem honesta — não
    // dizemos "fim de semana em andamento" quando o problema é outro.
    return {
      locked: true,
      code: TRANSFER_LOCK_CODE,
      stage: null,
      message:
        'Estado da temporada ilegível. A transferência é bloqueada por segurança até a leitura ser corrigida.',
    }
  }

  if (hint === 'FECHAMENTO_INCOMPLETO') {
    return {
      locked: true,
      code: TRANSFER_LOCK_CODE,
      stage: null,
      message:
        'O fechamento da última etapa ainda está pendente. Aguarde a homologação — a transferência libera depois dela.',
    }
  }

  // Número da rodada: é o caso de longe mais comum (weekendProgress existia).
  const roundNumber = Number(hint)
  if (hint && Number.isFinite(roundNumber) && roundNumber > 0) {
    return {
      locked: true,
      code: TRANSFER_LOCK_CODE,
      stage: `R${Math.trunc(roundNumber)}`,
      message:
        `Transferência bloqueada: o fim de semana já começou (etapa ${Math.trunc(roundNumber)}). ` +
        'Pilotos contratados agora só sobem no carro no GP seguinte.',
    }
  }

  // Nome de chave de sessão: o fim de semana começou por esse sinal.
  if (hint) {
    return {
      locked: true,
      code: TRANSFER_LOCK_CODE,
      stage: hint,
      message:
        'Transferência bloqueada: o fim de semana já começou. ' +
        'Pilotos contratados agora só sobem no carro no GP seguinte.',
    }
  }

  // Bloqueio pelo STATUS do evento (IN_PROGRESS/LOCKED/HOMOLOGATED…).
  const status = scan.status || ''
  return {
    locked: true,
    code: TRANSFER_LOCK_CODE,
    stage: status || null,
    message:
      `Transferência bloqueada: o GP está em andamento ou em fechamento${status ? ` (${status})` : ''}. ` +
      'Pilotos contratados agora só sobem no carro no GP seguinte.',
  }
}

/**
 * Formata um número de volta como identificador de GP do servidor ("R<n>").
 * Reexportado aqui para o painel não duplicar a regra.
 */
export function formatGpId(round: number | null | undefined): string | null {
  const n = Number(round)
  if (!Number.isFinite(n) || n <= 0) return null
  return `R${Math.trunc(n)}`
}
