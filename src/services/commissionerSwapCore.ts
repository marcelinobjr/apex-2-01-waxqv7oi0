// src/services/commissionerSwapCore.ts
// COMMISSIONER-01 — FASE 1: Inversão de titular e reserva.
//
// NÚCLEO PURO, SEM I/O: recebe os dados já carregados (contratos, estado) e
// decide/valida a inversão sem tocar em rede ou banco. Assim a mesma lógica é
// usada pela UI (prévia), pelo serviço (execução) e pela suíte de testes
// isolados (src/data/isolatedCommissionerSwapTests.ts) — fonte única de verdade.
//
// Regras da FASE 1 (spec verbatim do dono):
//   1. Titular específico (PRIMARY_1 ou PRIMARY_2) + reserva elegível.
//   2. Troca EXCLUSIVAMENTE as funções esportivas.
//   3. Contratos, salários, vigências e direitos financeiros preservados.
//   4. Nenhuma multa, rescisão ou renegociação pela inversão.
//   5. Composição final validada antes de confirmar.
//   6. Bloqueio retroativo: sessão iniciada/fechamento pendente no evento
//      corrente (eventos históricos COMPLETED com fechamento confirmado não
//      bloqueiam — correção do falso positivo, v0.0.781).
//   11. Composição estrutural (v0.0.782): a validação olha a ESCALAÇÃO COMPLETA
//       — exatamente um PRIMARY_1, um PRIMARY_2 e um RESERVE, três pilotos
//       distintos, contratos ACTIVE vigentes da mesma equipe/carreira. O
//       titular NÃO envolvido na inversão é legítimo e permanece inalterado
//       (correção do segundo falso positivo: "outro PRIMARY na equipe" não é
//       erro — é a composição canônica). Antes de executar, a troca de papéis
//       é SIMULADA e a composição resultante é revalidada inteira.
//   7. Escalação das próximas sessões elegíveis: ledger `driverProgressions`.
//   8. Autoria, horário, equipe, pilotos e papéis antes/depois: ledger `interventions`.
//   10. Reversível: rodar a inversão de novo troca de volta (nova operação auditável).

import { decodificarBytesParaTexto } from '@/lib/paddockNewsView'

/** Papéis esportivos trocáveis pela inversão. */
export type SwapRole = 'PRIMARY_1' | 'PRIMARY_2' | 'RESERVE'

/** Contrato mínimo que o núcleo precisa conhecer. */
export interface SwapContractLike {
  id: string
  driver_id: string
  team_id: string
  role: string
  contract_status: string
  start_season: number
  end_season: number
  salary_annual?: number
}

/** Estado mínimo da carreira (recortes de career_state que a inversão lê). */
export interface SwapStateLike {
  /**
   * Bloqueio de sessão (requisito 6): a fonte da verdade é season_events do
   * servidor — career_state NÃO tem coluna weekend_state. A UI/suííte passam
   * aqui um recorte do evento corrente (status + nomes de sessão).
   */
  session_events?: Array<{
    id?: string | null
    status?: string | null
    round?: number | null
    track_name?: string | null
    circuit_id?: string | null
    sessions_planned?: Array<{ code?: string; sessionType?: string }> | null
    results?: Record<string, unknown> | null
  }> | null
  contracts_ledger?: {
    reserveDriver?: { driverId?: string } | null
    interventions?: unknown[]
    driverProgressions?: Record<string, unknown>
  } | null
}

/**
 * COMMISSIONER-01 FASE 1 — correção do falso positivo (v0.0.781):
 * eventos históricos COMPLETED, com fechamento CONFIRMADO (homologatedResult
 * gravado), JAMAIS bloqueiam alterações futuras de escalação. A inversão só é
 * travada pelo evento CORRENTE quando:
 *   a) uma sessão dele foi iniciada (status em andamento, ou SCHEDULED com
 *      estado interativo/residual de sessão em results), ou
 *   b) há processamento de fechamento pendente (RECOVERABLE: resultado
 *      preservado aguardando homologação; ou COMPLETED sem homologatedResult,
 *      fechamento incompleto; ou HOMOLOGATED/FINALIZED em apuração).
 * Só estados REAIS do banco são lidos — nenhuma flag ou condição temporal.
 */
const EVENT_IN_PROGRESS_STATUS = ['IN_PROGRESS', 'IN_PROGRESS_LOCKED', 'LOCKED']

/** Estados de fechamento pendente: resultado/agendamento aguardando apuração. */
const EVENT_CLOSURE_PENDING_STATUS = ['RECOVERABLE', 'HOMOLOGATED', 'FINALIZED']

/**
 * Sinais de SESSÃO INICIADA em results de um evento ainda SCHEDULED
 * (padrão do pipeline): estado interativo de corrida/sprint ou progresso do
 * fim de semana. homologatedResult/raceResults num SCHEDULED são resíduos de
 * fechamento pendente, não sessão iniciada (cobre o caso c).
 */
const SESSION_STARTED_KEYS = [
  'interactiveSessionState',
  'sprintInteractiveState',
  'weekendProgress',
]

/** Fechamento CONFIRMADO de GP/Sprint: resultados oficiais homologados. */
export function hasConfirmedClosure(results: Record<string, unknown> | null | undefined): boolean {
  const r = results || {}
  return Boolean(r.homologatedResult || r.homologatedSprintResult)
}

/**
 * COMMISSIONER-01 v0.0.784 — normalização da leitura de `results` no cliente.
 * PocketBase pode entregar o campo JSON como objeto, string JSON crua ou bytes
 * (NEWS-BYTES-01). Antes o core lia `ev.results` tal como veio: quando vinha
 * string, `results.homologatedResult` ficava undefined e a prévia da UI
 * bloqueava erroneamente rodadas COMPLETED homologadas.
 * Retorna null quando o conteúdo é JSON MALFORMADO (o chamador recusa com
 * erro explícito, espelhando o hook do servidor).
 */
/**
 * v0.0.790 — CAUSA-RAIZ DA TELA PRETA (comprovada por reprodução):
 * os `results` das rodadas 1–6 COMPLETED chegam como BYTES GRANDES (resultados
 * homologados completos, ordem de 10^5 posições). `String.fromCharCode(...arr)`
 * com spread de array inteiro estoura a pilha (RangeError: Maximum call stack
 * size exceeded) dentro do useMemo do diálogo — como a prévia é calculada
 * durante o render e não havia ErrorBoundary, a página inteira caía.
 *
 * v0.0.791 — CORREÇÃO DEFINITIVA: TODA decodificação de bytes do cliente usa o
 * TextDecoder NATIVO (ver decodificarBytesParaTexto em src/lib/paddockNewsView.ts),
 * sem laço de concatenação de strings. As versões anteriores decodificavam com
 * spread (v0.0.789-) ou com blocos de 8192 (`+=`, v0.0.790): cada `+=` copia a
 * string acumulada inteira e, no NAVEGADOR, com buffers de ~10^5 bytes, a
 * concatenação repetida estoura a pilha do motor (RangeError) — mesmo sem
 * spread. A suíte em Node não reproduzia porque lá a concatenação em blocos
 * passa. TextDecoder decodifica o buffer inteiro de uma vez, em código nativo,
 * sem pilha de JS por caractere.
 */
// v0.0.791 — bytesParaTexto é agora um DELEGAÇÃO ao decodificador compartilhado
// do cliente (TextDecoder nativo), para que não exista MAIS DE UM caminho de
// decodificação no core (regra da tarefa: um único padrão, sem += em laço).
function bytesParaTexto(arr: ArrayLike<number>): string {
  return decodificarBytesParaTexto(arr)
}

/** Parse de texto para objeto JSON; vazio/'null' ⇒ {}; inválido/malformado ⇒ null. */
function parseJsonObjeto(txt: string): Record<string, unknown> | null {
  if (txt === '' || txt === 'null') return {}
  try {
    const parsed: unknown = JSON.parse(txt)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
    return null
  } catch {
    return null
  }
}

/**
 * Normaliza `results` (e campos JSON afins) para objeto, cobrindo TODAS as
 * formas concretas recebidas (mesma disciplina do hook commissioner_swap.js):
 *   null/undefined ⇒ {}            · objeto JSON válido ⇒ preservado
 *   string JSON ⇒ desserializada   · string vazia/'null' ⇒ {}
 *   TypedArray/DataView (buffer real) ⇒ vazio {} / conteúdo desserializado
 *   array numérico (bytes) ⇒ vazio {} / conteúdo desserializado em blocos
 *   buffer-like não puro (length numérica) ⇒ vazio {} / conteúdo desserializado
 * Dados históricos válidos NUNCA são classificados como vazios; estrutura não
 * vazia malformada segue erro controlado (null ⇒ RESULTS_MALFORMADOS).
 */
export function normalizeResultsLike(bruto: unknown): Record<string, unknown> | null {
  if (bruto === null || bruto === undefined) return {}
  if (typeof bruto === 'string') {
    return parseJsonObjeto(bruto)
  }
  if (typeof bruto !== 'object') return null

  // TypedArray/DataView: buffer de bytes real entregue pelo PocketBase.
  if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(bruto)) {
    const view = bruto as { length?: unknown; byteLength?: unknown }
    const len = typeof view.length === 'number' ? view.length : Number(view.byteLength ?? NaN)
    if (!Number.isFinite(len)) return null
    if (len === 0) return {}
    return parseJsonObjeto(bytesParaTexto(bruto as unknown as ArrayLike<number>))
  }

  if (Array.isArray(bruto)) {
    const arr = bruto as unknown[]
    if (arr.length === 0) return {}
    if (typeof arr[0] !== 'number') return null
    return parseJsonObjeto(bytesParaTexto(arr as number[]))
  }

  // Buffer-like não TypedArray: objeto com length numérica que não veio de
  // JSON.parse (constructor ≠ Object) — vazio ⇒ {}, conteúdo ⇒ bytes JSON.
  // Um objeto PURO (de JSON.parse) com chave `length` é JSON válido: preservado
  // (só é tratado como vazio se {"length": 0} for a única chave — nada útil).
  const qualquer = bruto as { length?: unknown; constructor?: unknown }
  if (typeof qualquer.length === 'number') {
    const eObjetoPuro = qualquer.constructor === Object
    const soTemLength = Object.keys(bruto as Record<string, unknown>).length === 1
    if (!eObjetoPuro || (qualquer.length === 0 && soTemLength)) {
      if (qualquer.length === 0) return {}
      const bytes: number[] = []
      const fonte = bruto as Record<string, unknown>
      for (let i = 0; i < (qualquer.length as number); i++) {
        bytes.push(Number(fonte[i]) || 0)
      }
      return parseJsonObjeto(bytesParaTexto(bytes))
    }
  }
  return bruto as Record<string, unknown>
}

/**
 * Bloqueio de sessão iniciada / fechamento pendente, lido de season_events.
 * Regra corrigida: COMPLETED + fechamento confirmado = histórico, NÃO bloqueia.
 */
export interface SeasonEventScan {
  blocked: boolean
  roundHint?: string
  status?: string
  /**
   * COMMISSIONER-SWAP-SCOPE-01 (Opção A — regulamento estrito):
   * preenchido quando o fim de semana corrente ainda NÃO rodou sessão em
   * pista (weekendProgress.currentStage 'Grid' ou 'SCHEDULED'): o swap é
   * permitido e aplicado no PRÓPRIO fim de semana (officialGrid).
   */
  currentWeekendEventId?: string
  currentWeekendStage?: string
}

/**
 * COMMISSIONER-SWAP-SCOPE-01: o fim de semana corrente é identificado por
 * weekendProgress em results de um evento SCHEDULED. O grid do fim de semana
 * é retrato congelado salvo em weekendProgress.officialGrid — foi isso que
 * deixou o reserva correr TLs/Qualy/corrida num swap executado no meio do
 * fim de semana (recibo CSE_954d284b…). REGRA (Opção A):
 *   - currentStage fora de 'Grid'/'SCHEDULED' (TL1..TL3/Q1..Q3/Sprint/
 *     Corrida/Podium…) ⇒ BLOQUEADO: a inversão vale apenas a partir do
 *     PRÓXIMO GP (recusada com mensagem clara).
 *   - currentStage 'Grid'/'SCHEDULED' ⇒ PERMITIDO no próprio fim de semana.
 */
export const WEEKEND_STARTED_STAGE_CODES = [
  'TL1',
  'TL2',
  'TL3',
  'Q1',
  'Q2',
  'Q3',
  'SQ1',
  'SQ2',
  'SQ3',
  'Sprint',
  'GridSprint',
  'Corrida',
  'Podium',
  'Strategy',
] as const

export function isWeekendStartedStage(stage: unknown): boolean {
  const s = String(stage || '').toUpperCase()
  return s !== '' && s !== 'GRID' && s !== 'SCHEDULED'
}

export function hasBlockingSeasonEvent(events: SwapStateLike['session_events']): SeasonEventScan {
  const list = Array.isArray(events) ? events : []
  for (const ev of list) {
    const status = String(ev?.status || '').toUpperCase()
    // v0.0.784: `results` pode chegar como objeto, string JSON ou bytes.
    const normalized = normalizeResultsLike(ev?.results)
    if (normalized === null) {
      // JSON malformado: bloqueia COM ERRO EXPLÍCITO (nunca libera por engano —
      // mesmo disciplina do hook servidor), sem afetar outros eventos.
      return { blocked: true, status, roundHint: 'RESULTS_MALFORMADOS' }
    }
    const results = normalized

    // a) Sessão em andamento neste evento.
    if (EVENT_IN_PROGRESS_STATUS.indexOf(status) >= 0) {
      return { blocked: true, status }
    }
    if (status === 'SCHEDULED') {
      // COMMISSIONER-SWAP-SCOPE-01: weekendProgress tem regra PRÓPRIA de escopo
      // (recusa em fim de semana rodado / aplicação no próprio grid quando
      // ainda em 'Grid'). Os demais sinais de sessão começada continuam
      // bloqueando.
      const wp = results.weekendProgress
      if (wp && typeof wp === 'object') {
        const stage = String((wp as Record<string, unknown>).currentStage || '')
        if (isWeekendStartedStage(stage)) {
          return {
            blocked: true,
            status,
            roundHint:
              String((wp as Record<string, unknown>).round || '') || 'FIM_DE_SEMANA_INICIADO',
          }
        }
        // Fim de semana ainda não rodou sessão on-track: permitido — o swap
        // será aplicado no próprio officialGrid deste evento.
        return {
          blocked: false,
          currentWeekendEventId: String(ev?.id || ''),
          currentWeekendStage: stage,
        }
      }
      for (const key of SESSION_STARTED_KEYS) {
        if (results[key]) {
          return { blocked: true, status, roundHint: key }
        }
      }
    }

    // b) Processamento de fechamento pendente neste evento.
    if (EVENT_CLOSURE_PENDING_STATUS.indexOf(status) >= 0) {
      return { blocked: true, status }
    }
    if (status === 'COMPLETED' && !hasConfirmedClosure(results)) {
      return { blocked: true, status, roundHint: 'FECHAMENTO_INCOMPLETO' }
    }
  }
  return { blocked: false }
}

/** Resultado de validação: ok, ou o motivo (para a prévia da UI). */
export interface SwapValidation {
  ok: boolean
  motivo?: string
  code?:
    | 'OK'
    | 'MISSING_INPUT'
    | 'DRIVER_NOT_CONTRACTED'
    | 'PRIMARY_ROLE_INVALID'
    | 'NOT_A_RESERVE'
    | 'ROLE_SAME'
    | 'TEAM_MISMATCH'
    | 'SESSION_STARTED'
    | 'COMPOSITION_INVALID'
    | 'YEAR_NOT_COVERED'
}

/**
 * COMMISSIONER-SWAP-SCOPE-01: GP de vigência da inversão.
 *  - stage === 'Grid'     ⇒ vale a partir do próximo treino DO FIM DE SEMANA
 *    ATUAL (o swap é aplicado no próprio officialGrid).
 *  - fim de semana já iniciado ⇒ vale apenas a partir do PRÓXIMO GP da carreira
 *    (swap no corrente é recusado pelo hook).
 */
export interface SwapScope {
  stage: 'CURRENT_WEEKEND' | 'NEXT_GP'
  /** Nome do GP de vigência (track_name do evento correspondente). */
  nextGpName?: string
  /** Rodada do GP de vigência, quando conhecida. */
  nextGpRound?: number
}

export interface SwapPreview {
  primaryContractId: string
  reserveContractId: string
  primaryDriverId: string
  reserveDriverId: string
  roleBefore: {
    primaryDriverId: string
    primaryRole: SwapRole
    reserveDriverId: string
    reserveRole: SwapRole
  }
  roleAfter: {
    primaryDriverId: string
    primaryRole: SwapRole
    reserveDriverId: string
    reserveRole: SwapRole
  }
  contractsPreserved: boolean
  salaryPreserved: boolean
  financialImpact: {
    mutacaoContratual: 0
    multa: 0
    renegociacao: false
    caixaDelta: 0
    custoCapDelta: 0
  }
  nextSessionEligible: boolean
  /**
   * COMMISSIONER-SWAP-SCOPE-01: GP a partir do qual a inversão vale
   * (próprio fim de semana quando currentStage 'Grid'; próximo GP caso contrário).
   */
  scope: SwapScope
}

// ---------------------------------------------------------------------------
// Validação
// ---------------------------------------------------------------------------

/** Papel de um piloto na equipe na temporada `year`, pelo contrato vigente. */
export function getActiveContract(
  contracts: SwapContractLike[],
  driverId: string,
  teamId: string,
  year: number,
): SwapContractLike | null {
  const vigentes = contracts.filter(
    (c) =>
      c.driver_id === driverId &&
      c.team_id === teamId &&
      String(c.contract_status).toUpperCase() === 'ACTIVE' &&
      Number(c.start_season) <= year &&
      Number(c.end_season) >= year,
  )
  if (vigentes.length === 0) return null
  // Empate: o contrato que cobre mais adiante (o mais longo) manda.
  return vigentes.reduce((a, b) => (Number(b.end_season) > Number(a.end_season) ? b : a))
}

/**
 * Valida a COMPOSIÇÃO ESTRUTURAL de uma escalação (requisito 1 da FASE 1,
 * reescrita em v0.0.782): para a lista de contratos ACTIVE vigentes da
 * equipe/temporada exige:
 *   - exatamente um PRIMARY_1;
 *   - exatamente um PRIMARY_2;
 *   - exatamente um RESERVE;
 *   - três pilotos distintos;
 *   - nenhum outro contrato além desses três papéis.
 * Fonte única de verdade: usada pelo núcleo (prévia), pela suíte e espelhada
 * no hook do servidor, que é a autoridade final.
 */
export interface TeamCompositionCheck {
  ok: boolean
  /** Contagem real por papel (diagnóstico e mensagem específica). */
  counts: { PRIMARY_1: number; PRIMARY_2: number; RESERVE: number; OTHER: number }
  distinctDrivers: number
  /** Inconsistências reais encontradas — uma linha por problema. */
  problemas: string[]
  /** Mensagem pronta para exibição (vazia quando ok). */
  motivo: string
}

export function validateTeamComposition(contracts: SwapContractLike[]): TeamCompositionCheck {
  const counts = { PRIMARY_1: 0, PRIMARY_2: 0, RESERVE: 0, OTHER: 0 }
  for (const c of contracts) {
    const role = String(c.role || '').toUpperCase()
    if (role === 'PRIMARY_1') counts.PRIMARY_1++
    else if (role === 'PRIMARY_2') counts.PRIMARY_2++
    else if (role === 'RESERVE') counts.RESERVE++
    else counts.OTHER++
  }
  const distinctDrivers = new Set(contracts.map((c) => c.driver_id)).size
  const problemas: string[] = []

  if (counts.PRIMARY_1 !== 1) {
    problemas.push(
      counts.PRIMARY_1 === 0
        ? 'A escalação precisa de exatamente um titular PRIMARY_1 (encontrado: nenhum).'
        : `PRIMARY_1 duplicado: a escalação tem ${counts.PRIMARY_1} contratos PRIMARY_1 (exatamente 1 é permitido).`,
    )
  }
  if (counts.PRIMARY_2 !== 1) {
    problemas.push(
      counts.PRIMARY_2 === 0
        ? 'A escalação precisa de exatamente um titular PRIMARY_2 (encontrado: nenhum).'
        : `PRIMARY_2 duplicado: a escalação tem ${counts.PRIMARY_2} contratos PRIMARY_2 (exatamente 1 é permitido).`,
    )
  }
  if (counts.RESERVE !== 1) {
    problemas.push(
      counts.RESERVE === 0
        ? 'A escalação precisa de exatamente um reserva RESERVE (encontrado: nenhum).'
        : `Reserva duplicado: a escalação tem ${counts.RESERVE} contratos RESERVE (exatamente 1 é permitido).`,
    )
  }
  if (counts.OTHER > 0) {
    problemas.push(
      `${counts.OTHER} contrato(s) ativo(s) com papel fora de PRIMARY_1/PRIMARY_2/RESERVE na equipe.`,
    )
  }
  if (contracts.length !== 3 || distinctDrivers !== 3) {
    problemas.push(
      `A escalação precisa de três pilotos distintos (encontrados: ${distinctDrivers} piloto(s) em ${contracts.length} contrato(s) ativo(s)).`,
    )
  }
  return {
    ok: problemas.length === 0,
    counts,
    distinctDrivers,
    problemas,
    motivo: problemas.join(' '),
  }
}

/**
 * Simula a troca de papéis do par escolhido sobre a composição atual e valida
 * a composição RESULTANTE (requisito 2 da spec: simular antes de executar e
 * rejeitar somente inconsistências reais, com mensagem específica).
 * Não é I/O: recebe os contratos já carregados e devolve o estado simulado.
 */
export function simulateSwapComposition(input: {
  contracts: SwapContractLike[]
  primaryContractId: string
  reserveContractId: string
  roleP: SwapRole
  roleR: SwapRole
}): { after: SwapContractLike[]; check: TeamCompositionCheck } {
  const after = input.contracts.map((c) => {
    if (c.id === input.primaryContractId) return { ...c, role: input.roleR }
    if (c.id === input.reserveContractId) return { ...c, role: input.roleP }
    return c
  })
  return { after, check: validateTeamComposition(after) }
}

/**
 * Valida a inversão (requisitos 1, 2, 5 e 6). Não executa nada.
 * A composição é validada de forma ESTRUTURAL: a composição atual deve ser
 * canônica (um PRIMARY_1, um PRIMARY_2, um RESERVE) e, após SIMULAR a troca
 * dos papéis do par escolhido, a composição final também deve ser canônica.
 * O titular não envolvido é legítimo e permanece inalterado — "existir outro
 * PRIMARY na equipe" NÃO é mais erro (era o falso positivo).
 */
export function validateSwap(input: {
  contracts: SwapContractLike[]
  state: SwapStateLike | null
  teamId: string
  seasonYear: number
  primaryDriverId: string
  reserveDriverId: string
}): SwapValidation {
  const { contracts, state, teamId, seasonYear, primaryDriverId, reserveDriverId } = input
  if (!primaryDriverId || !reserveDriverId || !teamId || !seasonYear) {
    return { ok: false, code: 'MISSING_INPUT', motivo: 'Parâmetros da inversão ausentes.' }
  }
  if (primaryDriverId === reserveDriverId) {
    return {
      ok: false,
      code: 'ROLE_SAME',
      motivo: 'Titular e reserva precisam ser pilotos diferentes.',
    }
  }

  // Sessão em andamento / fechamento pendente — fonte da verdade é
  // season_events (career_state não tem coluna weekend_state). Eventos
  // históricos COMPLETED com fechamento confirmado NÃO bloqueiam.
  const evBlock = hasBlockingSeasonEvent(state?.session_events)
  if (evBlock.blocked) {
    return {
      ok: false,
      code: 'SESSION_STARTED',
      motivo:
        evBlock.roundHint === 'FECHAMENTO_INCOMPLETO'
          ? 'Fechamento da última etapa ainda pendente' +
            (evBlock.status ? ` (evento ${evBlock.status})` : '') +
            '. Aguarde a homologação para inverter.'
          : evBlock.roundHint === 'RESULTS_MALFORMADOS'
            ? 'Estado da temporada corrompido (results ilegível). A inversão é bloqueada por segurança.'
            : 'Fim de semana em andamento — a inversão vale apenas a partir do próximo GP. ' +
              'Solicite antes do primeiro treino livre.',
    }
  }

  const cp = getActiveContract(contracts, primaryDriverId, teamId, seasonYear)
  if (!cp) {
    return {
      ok: false,
      code: 'DRIVER_NOT_CONTRACTED',
      motivo: 'O titular escolhido não tem contrato vigente nesta equipe nesta temporada.',
    }
  }
  const cr = getActiveContract(contracts, reserveDriverId, teamId, seasonYear)
  if (!cr) {
    return {
      ok: false,
      code: 'NOT_A_RESERVE',
      motivo: 'O reserva escolhido não tem contrato vigente nesta equipe nesta temporada.',
    }
  }

  const roleP = String(cp.role).toUpperCase() as SwapRole
  const roleR = String(cr.role).toUpperCase() as SwapRole
  if (roleP !== 'PRIMARY_1' && roleP !== 'PRIMARY_2') {
    return {
      ok: false,
      code: 'PRIMARY_ROLE_INVALID',
      motivo: `O piloto selecionado como titular ocupa o papel ${roleP}, não PRIMARY_1/PRIMARY_2.`,
    }
  }
  if (roleR !== 'RESERVE') {
    return {
      ok: false,
      code: 'NOT_A_RESERVE',
      motivo: `O piloto selecionado como reserva ocupa o papel ${roleR}, não RESERVE.`,
    }
  }
  if (cp.id === cr.id) {
    return { ok: false, code: 'ROLE_SAME', motivo: 'Contratos idênticos: nada a inverter.' }
  }

  // Requisito 1 (regra nova, v0.0.782): composição estrutural da escalação
  // COMPLETA — o titular não envolvido é legítimo. Valida o estado ATUAL…
  const vigentes = contracts.filter(
    (c) =>
      c.team_id === teamId &&
      String(c.contract_status).toUpperCase() === 'ACTIVE' &&
      Number(c.start_season) <= seasonYear &&
      Number(c.end_season) >= seasonYear,
  )
  const antes = validateTeamComposition(vigentes)
  if (!antes.ok) {
    return {
      ok: false,
      code: 'COMPOSITION_INVALID',
      motivo: `Composição atual inválida — ${antes.motivo}`,
    }
  }

  // …e, requisito 2, SIMULA a troca dos papéis e revalida a composição final.
  const depois = simulateSwapComposition({
    contracts: vigentes,
    primaryContractId: cp.id,
    reserveContractId: cr.id,
    roleP,
    roleR,
  })
  if (!depois.check.ok) {
    return {
      ok: false,
      code: 'COMPOSITION_INVALID',
      motivo: `Composição final inválida após a inversão — ${depois.check.motivo}`,
    }
  }

  return { ok: true, code: 'OK' }
}

// ---------------------------------------------------------------------------
// COMMISSIONER-SWAP-SCOPE-01 — GP de vigência (Opção A: regulamento estrito).
// Fim de semana corrente ainda em 'Grid' ⇒ a inversão vale a partir do próximo
// treino DO PRÓPRIO FIM DE SEMANA. Fim de semana JÁ INICIADO ⇒ a inversão só
// vale a partir do PRÓXIMO GP da carreira (o swap no corrente é recusado).
// O nome do GP é o track_name do evento correspondente em session_events.
// ---------------------------------------------------------------------------
export function computeSwapScope(state: SwapStateLike | null): SwapScope {
  const scan = hasBlockingSeasonEvent(state?.session_events)
  if (scan.blocked) {
    // Fim de semana em andamento: o swap no corrente é recusado — a vigência
    // é o próximo evento SCHEDULED/COMPLETED da lista (ordem já decrescente
    // de rodada), ou seja, o primeiro com rodada MENOR que a do corrente.
    let corrente: { round: number; name: string } | null = null
    const list = Array.isArray(state?.session_events) ? state!.session_events : []
    for (const ev of list) {
      const normalized = normalizeResultsLike(ev?.results)
      const wp =
        normalized && typeof normalized === 'object'
          ? (normalized as Record<string, unknown>).weekendProgress
          : null
      if (
        wp &&
        typeof wp === 'object' &&
        isWeekendStartedStage((wp as Record<string, unknown>).currentStage)
      ) {
        corrente = {
          round: Number((wp as Record<string, unknown>).round || ev?.round || 0),
          name: String(ev?.track_name || ev?.circuit_id || 'próximo GP'),
        }
        break
      }
    }
    const proximo = corrente ? proximoEventoApos(state, corrente.round) : null
    return {
      stage: 'NEXT_GP',
      nextGpName: proximo ? proximo.name : 'próximo GP',
      nextGpRound: proximo ? proximo.round : undefined,
    }
  }
  if (scan.currentWeekendEventId) {
    return {
      stage: 'CURRENT_WEEKEND',
      nextGpName: proximoEventoAposNome(scan.currentWeekendEventId, state),
      nextGpRound: undefined,
    }
  }
  // Sem fim de semana em andamento (interseason): vale o próximo GP da carreira.
  const proximo = proximoEventoApos(state, Number.MAX_SAFE_INTEGER)
  return {
    stage: 'NEXT_GP',
    nextGpName: proximo ? proximo.name : 'próximo GP',
    nextGpRound: proximo ? proximo.round : undefined,
  }
}

/** Primeiro evento com rodada ESTRITAMENTE MENOR que `round` (próximo GP). */
function proximoEventoApos(
  state: SwapStateLike | null,
  round: number,
): { round: number; name: string } | null {
  const list = Array.isArray(state?.session_events) ? state!.session_events : []
  let melhor: { round: number; name: string } | null = null
  for (const ev of list) {
    const r = Number(ev?.round || 0)
    if (r >= round) continue
    if (!melhor || r > melhor.round) {
      melhor = { round: r, name: String(ev?.track_name || ev?.circuit_id || 'próximo GP') }
    }
  }
  return melhor
}

/** Nome do evento identificado como fim de semana corrente (por id). */
function proximoEventoAposNome(eventId: string, state: SwapStateLike | null): string {
  const list = Array.isArray(state?.session_events) ? state!.session_events : []
  for (const ev of list) {
    if (String(ev?.id || '') === eventId) {
      return String(ev?.track_name || ev?.circuit_id || 'próximo treino do fim de semana atual')
    }
  }
  return 'próximo treino do fim de semana atual'
}

// ---------------------------------------------------------------------------
// Prévia (requisito 9)
// ---------------------------------------------------------------------------

/** Monta a prévia dos efeitos para confirmação — sem executar nada. */
export function buildSwapPreview(input: {
  contracts: SwapContractLike[]
  state: SwapStateLike | null
  teamId: string
  seasonYear: number
  primaryDriverId: string
  reserveDriverId: string
}): { preview: SwapPreview | null; validation: SwapValidation } {
  const v = validateSwap(input)
  if (!v.ok || !input.state) return { preview: null, validation: v }

  const { contracts, state, teamId, seasonYear, primaryDriverId, reserveDriverId } = input
  const cp = getActiveContract(contracts, primaryDriverId, teamId, seasonYear)
  const cr = getActiveContract(contracts, reserveDriverId, teamId, seasonYear)
  if (!cp || !cr) return { preview: null, validation: v }

  const roleP = String(cp.role).toUpperCase() as SwapRole
  const roleR = String(cr.role).toUpperCase() as SwapRole

  return {
    preview: {
      primaryContractId: cp.id,
      reserveContractId: cr.id,
      primaryDriverId,
      reserveDriverId,
      roleBefore: {
        primaryDriverId,
        primaryRole: roleP,
        reserveDriverId,
        reserveRole: roleR,
      },
      roleAfter: {
        primaryDriverId,
        primaryRole: roleR,
        reserveDriverId,
        reserveRole: roleP,
      },
      contractsPreserved: true,
      salaryPreserved: true,
      financialImpact: {
        mutacaoContratual: 0,
        multa: 0,
        renegociacao: false,
        caixaDelta: 0,
        custoCapDelta: 0,
      },
      nextSessionEligible: true,
      scope: computeSwapScope(state),
    },
    validation: v,
  }
}
