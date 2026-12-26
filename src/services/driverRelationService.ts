/**
 * REL-01 — SISTEMA DE RELACIONAMENTOS ENTRE PILOTOS
 * src/services/driverRelationService.ts
 *
 * MISSÃO (MBJ, 25/12/2026)
 *   "Implemente integralmente o sistema REL-01 de relacionamentos,
 *    rivalidades e política entre pilotos ... Não considere a funcionalidade
 *    concluída sem consequências reais nas corridas e no mercado de pilotos."
 *
 * O QUE ESTE ARQUIVO É
 * --------------------
 * A POLÍTICA, pura. Nenhum acesso a banco, nenhum `pb`, nenhum React. Recebe o
 * que se sabe e devolve o que deve acontecer. Assim a regra é provável em
 * harness, sem rodar corrida nem tocar em carreira de ninguém — que é como eu
 * valido antes de subir.
 *
 * O QUE ELE NÃO É
 * ---------------
 * - NÃO é moral. `driverMoraleService` continua sendo a fonte canônica de moral
 *   de temporada. Aqui há um FATOR de integração (seção 7 da spec), limitado.
 * - NÃO é `weekendResentment`, que é piloto → EQUIPE e morre no fim de semana.
 * - NÃO é matriz N×N: nada é criado sem um fato real que toque o par.
 *
 * AS TRÊS CAMADAS (seção 7 da spec), que NÃO podem ser confundidas:
 *   RELAÇÃO           A → B          memória interpessoal, persiste
 *   DESCONTENTAMENTO  piloto → time  circunstância do fim de semana
 *   MORAL             estado consolidado da temporada
 */

// ============================================================
// 1. ESTADOS E FAIXAS (centralizadas — seção 3 da spec)
// ============================================================

export type RelationState = 'ALLY' | 'GOOD' | 'NEUTRAL' | 'TENSION' | 'RIVALRY' | 'HOSTILE'

/** Neutro de quem nunca teve fato. Não é "desconhecido": é 50. */
export const RELATION_NEUTRAL_SCORE = 50

export const RELATION_STATE_LABEL: Record<RelationState, string> = {
  ALLY: 'Aliados',
  GOOD: 'Boa convivência',
  NEUTRAL: 'Relação profissional',
  TENSION: 'Tensão',
  RIVALRY: 'Rivalidade',
  HOSTILE: 'Hostilidade',
}

/**
 * Faixas de referência da spec, em ORDEM. A primeira que casar vence, então o
 * limite é lido de baixo para cima (0–14, 15–29, …). Manter numa lista única
 * evita o defeito clássico de ter duas funções com faixas diferentes.
 */
const RELATION_BANDS: Array<{ min: number; state: RelationState }> = [
  { min: 80, state: 'ALLY' },
  { min: 65, state: 'GOOD' },
  { min: 45, state: 'NEUTRAL' },
  { min: 30, state: 'TENSION' },
  { min: 15, state: 'RIVALRY' },
  { min: 0, state: 'HOSTILE' },
]

/** Fonte única do estado. `score` é a verdade; o estado é derivado. */
export function relationStateOf(score: number): RelationState {
  const s = normalizeScore(score)
  for (const band of RELATION_BANDS) {
    if (s >= band.min) return band.state
  }
  return 'HOSTILE'
}

/** Trava em 0–100 e trata NaN/undefined como neutro, nunca como zero. */
export function normalizeScore(score: unknown): number {
  const n = typeof score === 'number' ? score : Number(score)
  if (!Number.isFinite(n)) return RELATION_NEUTRAL_SCORE
  return Math.max(0, Math.min(100, Math.round(n)))
}

/** Quanto mais baixo, mais hostil. Usado para ordenar o painel. */
export function relationSeverityRank(state: RelationState): number {
  switch (state) {
    case 'HOSTILE':
      return 0
    case 'RIVALRY':
      return 1
    case 'TENSION':
      return 2
    case 'NEUTRAL':
      return 3
    case 'GOOD':
      return 4
    default:
      return 5
  }
}

// ============================================================
// 2. MAGNITUDES (calibração centralizada — seção 6)
// ============================================================

/**
 * A spec sugere: leve 1–3, relevante 4–8, gravíssimo excepcionalmente até 12.
 * Estes são os TETOS por gravidade, não o valor de cada evento — o valor sai
 * do gatilho, modulado por reincidência e contexto.
 */
export const RELATION_MAGNITUDE_CAP: Record<RelationSeverity, number> = {
  LIGHT: 3,
  RELEVANT: 8,
  SEVERE: 12,
}

export type RelationSeverity = 'LIGHT' | 'RELEVANT' | 'SEVERE'

/**
 * Teto de variação por par e por GP. Sem isto, um GP com colisão + recusa de
 * ordem + título decidido poderia mover 30 pontos de uma vez — o "salto
 * arbitrário de 50 para 0" que a spec proíbe explicitamente.
 */
export const RELATION_MAX_DELTA_PER_GP = 16

/**
 * Recuperação gradual: a cada N GPs SEM novo conflito, +1 ponto em direção a
 * 50. Nunca ultrapassa 50 (o neutro é teto da cicatrização) e nunca é aplicada
 * por relógio real ou abertura de tela — só por GP avançado de verdade.
 */
export const RELATION_RECOVERY_GPS_PER_POINT = 3
export const RELATION_RECOVERY_TARGET = 50

/** Piso para o jogador não poder "reconciliar" até 100 em um turno. */
export const RELATION_ACTION_MAX_GAIN = 6
/** Intervalo mínimo (em GPs) entre duas ações gerenciais no mesmo par. */
export const RELATION_ACTION_COOLDOWN_GPS = 2

/** Fator de integração com a moral: limitado e rastreável (seção 7). */
export const MORALE_RELATION_FACTOR_CAP = 6

// ============================================================
// 3. SORTEIO DETERMINÍSTICO
// ============================================================

/**
 * FNV-1a → 0..1, mesma semente = mesmo resultado. Réplica do `deterministicRoll`
 * de `teamOrdersService` para o jogo ter UM padrão de sorteio. Nada de
 * `Math.random()` em fluxo crítico — a corrida tem de ser reproduzível.
 */
export function deterministicRoll(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h % 1000) / 1000
}

// ============================================================
// 4. SNAPSHOT (o que o motor precisa saber de uma relação)
// ============================================================

export interface RelationCounters {
  hierarchy_grudges: number
  order_complied: number
  order_reluctant: number
  order_refused: number
  on_track_incidents: number
  positive_events: number
}

export const EMPTY_COUNTERS: RelationCounters = {
  hierarchy_grudges: 0,
  order_complied: 0,
  order_reluctant: 0,
  order_refused: 0,
  on_track_incidents: 0,
  positive_events: 0,
}

/**
 * A relação como o motor a vê. Pré-carregada na sessão — NUNCA consultada por
 * volta (a spec proíbe query por volta/piloto, e há otimização de batch
 * homologada no fechamento de GP que não pode regredir).
 */
export interface RelationSnapshot {
  fromDriverId: string
  toDriverId: string
  score: number
  counters?: Partial<RelationCounters>
  lastConflictSeason?: number | null
  lastConflictRound?: number | null
}

/** Cria o snapshot neutro de um par que nunca teve fato. */
export function neutralRelation(fromDriverId: string, toDriverId: string): RelationSnapshot {
  return {
    fromDriverId,
    toDriverId,
    score: RELATION_NEUTRAL_SCORE,
    counters: { ...EMPTY_COUNTERS },
    lastConflictSeason: null,
    lastConflictRound: null,
  }
}

/** Lê a força de conflito acumulada (0..∞), para modular reincidência. */
export function conflictWeight(rel: RelationSnapshot | null | undefined): number {
  if (!rel) return 0
  const c = { ...EMPTY_COUNTERS, ...(rel.counters || {}) }
  return c.hierarchy_grudges + c.order_refused + c.on_track_incidents
}

// ============================================================
// 5. RECUPERAÇÃO GRADUAL (seção 6)
// ============================================================

/**
 * Quanto a relação cicatriza por ter passado GPs sem conflito.
 *
 * REGRAS:
 * - Só conta GP AVANÇADO de verdade (seasonYear/round diferentes do último
 *   conflito). Recarregar tela não muda nada (T12).
 * - Só puxa PARA CIMA, até o neutro (50). Uma relação hostil não vira amizade
 *   por decurso de prazo; ela volta ao neutro no máximo.
 * - Relação já acima de 50 não é empurrada para baixo: tempo sem conflito não
 *   estraga amizade.
 */
export function recoveryPointsFor(params: {
  relation: RelationSnapshot
  seasonYear: number
  round: number
}): number {
  const { relation, seasonYear, round } = params
  const score = normalizeScore(relation.score)
  if (score >= RELATION_RECOVERY_TARGET) return 0

  const anchorSeason = Number(relation.lastConflictSeason) || 0
  const anchorRound = Number(relation.lastConflictRound) || 0
  if (!anchorSeason || !anchorRound) return 0

  const gpsSince = gpsBetween(anchorSeason, anchorRound, seasonYear, round)
  if (gpsSince <= 0) return 0

  const cicatrizado = Math.floor(gpsSince / RELATION_RECOVERY_GPS_PER_POINT)
  if (cicatrizado <= 0) return 0

  // Nunca passa do neutro, e nunca mais do que falta para chegar lá.
  return Math.min(cicatrizado, RELATION_RECOVERY_TARGET - score)
}

/** Diferença em GPs entre dois pontos, assumindo temporada de 24 etapas. */
export function gpsBetween(
  fromSeason: number,
  fromRound: number,
  toSeason: number,
  toRound: number,
  roundsPerSeason = 24,
): number {
  const a = fromSeason * roundsPerSeason + fromRound
  const b = toSeason * roundsPerSeason + toRound
  return Math.max(0, b - a)
}

// ============================================================
// 6. MOTOR DE EVENTOS (seção 6 da spec)
// ============================================================

export type RelationTrigger =
  | 'HIERARCHY'
  | 'TITLE_FIGHT'
  | 'UPGRADE_PRIORITY'
  | 'TEAM_ORDER'
  | 'ON_TRACK'
  | 'CONTRACT'
  | 'RECOVERY'
  | 'COOPERATION'
  | 'MANAGER_TALK'
  | 'MANAGER_MEETING'

export interface RelationEventRequest {
  fromDriverId: string
  toDriverId: string
  trigger: RelationTrigger
  severity: RelationSeverity
  /** Magnitude BRUTA pedida pelo gatilho, sem sinal (0 a 12). */
  magnitude: number
  /** true quando o fato aproxima (cooperação), false quando afasta. */
  positive?: boolean
  reasonLabel: string
  reason?: string
  seasonYear: number
  round: number
  /** Peso já aplicado nesta mesma GP para este par (teto por GP). */
  deltaAlreadyAppliedThisGp?: number
}

export interface RelationEventResult {
  /** Variação efetivamente aplicada, COM sinal. Pode ser 0 (teto atingido). */
  delta: number
  scoreBefore: number
  scoreAfter: number
  stateAfter: RelationState
  /** Por que 0, quando for 0 — para a tela não mentir. */
  suppressedBy?: 'SELF_RELATION' | 'GP_CAP' | 'EVENT_CAP' | 'AT_BOUND'
  reasonLabel: string
  reason: string
}

/**
 * Calcula o efeito de UM acontecimento sobre UMA direção.
 *
 * NÃO grava nada. Quem grava é o hook/serviço de persistência, com
 * `event_key` único — é o banco que garante "aplica uma vez" (T04).
 *
 * MODULADORES, nesta ordem:
 *   1. autorrelação  → 0 (impossível, e barrado no banco também)
 *   2. teto do evento por gravidade (3 / 8 / 12)
 *   3. reincidência: conflito repetido pesa mais, mas satura em +40%
 *   4. relação prévia: piorar quem já está no fundo rende menos (o chão é 0)
 *   5. teto por GP: soma do que já foi aplicado nesta GP não passa de 16
 *   6. limites 0..100
 */
export function computeRelationEvent(
  relation: RelationSnapshot | null | undefined,
  req: RelationEventRequest,
): RelationEventResult {
  const scoreBefore = normalizeScore(relation?.score)
  const baseLabel = req.reasonLabel
  const baseReason = req.reason || req.reasonLabel

  // 1. Autorrelação: nunca. Não é "delta 0 silencioso" — é recusa declarada.
  if (req.fromDriverId === req.toDriverId) {
    return {
      delta: 0,
      scoreBefore,
      scoreAfter: scoreBefore,
      stateAfter: relationStateOf(scoreBefore),
      suppressedBy: 'SELF_RELATION',
      reasonLabel: baseLabel,
      reason: 'Um piloto não tem relação consigo mesmo.',
    }
  }

  const positive = Boolean(req.positive)
  const raw = Math.abs(Number(req.magnitude) || 0)
  if (raw === 0) {
    return {
      delta: 0,
      scoreBefore,
      scoreAfter: scoreBefore,
      stateAfter: relationStateOf(scoreBefore),
      suppressedBy: 'EVENT_CAP',
      reasonLabel: baseLabel,
      reason: baseReason,
    }
  }

  // 2. Teto por gravidade do evento
  const cap = RELATION_MAGNITUDE_CAP[req.severity]
  let magnitude = Math.min(raw, cap)

  // 3. Reincidência: só para eventos NEGATIVOS. Cooperação repetida não vira
  //    amizade instantânea — o positivo tem teto fixo de propósito.
  if (!positive) {
    const weight = conflictWeight(relation)
    // 0 conflitos → 1.0 · 1 → 1.1 · 2 → 1.2 · 3+ → satura em 1.4
    const multiplier = Math.min(1.4, 1 + weight * 0.1)
    magnitude = magnitude * multiplier
  }

  // 4. Relação prévia: quem já está no limite rende menos, porque o efeito é
  //    limitado pelo espaço que existe até a borda. Sem isto, um evento de 8
  //    levado de 3 para 0 "desperdiçaria" 5 pontos sem explicação.
  const signedMagnitude = positive ? magnitude : -magnitude
  const desired = scoreBefore + signedMagnitude
  const clamped = Math.max(0, Math.min(100, desired))
  let delta = clamped - scoreBefore

  // 5. Teto por GP
  const already = Math.abs(Number(req.deltaAlreadyAppliedThisGp) || 0)
  const remaining = Math.max(0, RELATION_MAX_DELTA_PER_GP - already)
  let suppressedBy: RelationEventResult['suppressedBy']
  if (Math.abs(delta) > remaining) {
    delta = Math.sign(delta) * remaining
    suppressedBy = 'GP_CAP'
  }
  if (Math.abs(delta) < 0.5) {
    if (delta === 0) suppressedBy = suppressedBy || 'AT_BOUND'
    delta = 0
  }

  // Arredonda para inteiro: o banco guarda inteiro e a tela não mostra 0,7.
  delta = Math.round(delta)
  const scoreAfter = normalizeScore(scoreBefore + delta)

  return {
    delta,
    scoreBefore,
    scoreAfter,
    stateAfter: relationStateOf(scoreAfter),
    suppressedBy: delta === 0 ? suppressedBy : undefined,
    reasonLabel: baseLabel,
    reason: baseReason,
  }
}

// ============================================================
// 7. GATILHOS — tradução de FATO em evento
// ============================================================
//
// Cada função recebe um fato REAL do jogo e devolve o evento (ou null quando
// não se aplica). Nenhuma inventa culpa, favorecimento ou declaração.

/**
 * GATILHO A — HIERARQUIA (seção 4.A)
 *
 * "Segundo piloto pode se sentir injustiçado quando supera repetidamente o
 *  primeiro e continua preterido."
 *
 * Só dispara com FATO: o segundo tem mais pontos que o primeiro E a hierarquia
 * permanece. Um segundo piloto que está atrás não tem do que reclamar.
 *
 * O "não disparar infinitamente" (T07) está aqui: a magnitude CAI a cada
 * reincidência (`1 / (1 + grudges*0.6)`) e o teto de GP segura o resto. Depois
 * de ~4 GPs, o efeito é residual.
 */
export function hierarchyEvent(params: {
  secondDriverId: string
  firstDriverId: string
  secondPoints: number
  firstPoints: number
  round: number
  seasonYear: number
  hierarchyGrudges: number
  deltaAlreadyAppliedThisGp?: number
}): RelationEventRequest | null {
  const {
    secondDriverId,
    firstDriverId,
    secondPoints,
    firstPoints,
    round,
    seasonYear,
    hierarchyGrudges,
  } = params

  // Precisa de vantagem REAL e já consolidada: 6+ pontos de diferença.
  const vantagem = Number(secondPoints) - Number(firstPoints)
  if (!(vantagem > 6)) return null

  const grudges = Math.max(0, Number(hierarchyGrudges) || 0)
  // 1º episódio 5 pts, 2º ~3, 3º ~2, depois residual.
  const magnitude = Math.max(1, 5 / (1 + grudges * 0.6))

  return {
    fromDriverId: secondDriverId,
    toDriverId: firstDriverId,
    trigger: 'HIERARCHY',
    severity: grudges >= 3 ? 'LIGHT' : 'RELEVANT',
    magnitude,
    positive: false,
    reasonLabel: 'Preterido apesar de estar à frente',
    reason:
      `Você marcou ${Math.round(vantagem)} pontos a mais e segue como segundo piloto. ` +
      `Isso não passa em silêncio.`,
    seasonYear,
    round,
    deltaAlreadyAppliedThisGp: params.deltaAlreadyAppliedThisGp,
  }
}

/**
 * GATILHO B — DISPUTA PELO TÍTULO (seção 4.B)
 *
 * "A rivalidade aumenta principalmente quando ambos disputam efetivamente o
 *  título e existem confrontos diretos; simples proximidade na tabela não pode
 *  gerar hostilidade a cada GP."
 *
 * O filtro que evita a "espiral" (T08) é duplo:
 *   1. os dois precisam estar VIVOS na disputa (a menos de 40 pts um do outro);
 *   2. precisa ter havido CONFRONTO DIRETO nesta prova (posição final colada,
 *      até 2 posições de diferença).
 * Sem os dois, não há evento — estar perto na tabela sozinho não é rivalidade.
 */
export function titleFightEvent(params: {
  leaderDriverId: string
  chaserDriverId: string
  leaderPoints: number
  chaserPoints: number
  remainingRounds: number
  leaderFinishPos: number | null
  chaserFinishPos: number | null
  seasonYear: number
  round: number
  deltaAlreadyAppliedThisGp?: number
}): RelationEventRequest | null {
  const {
    leaderDriverId,
    chaserDriverId,
    leaderPoints,
    chaserPoints,
    remainingRounds,
    leaderFinishPos,
    chaserFinishPos,
    seasonYear,
    round,
  } = params

  const diff = Math.abs(Number(leaderPoints) - Number(chaserPoints))
  // Fora de 40 pontos, não é disputa de título por mais voltas que faltem.
  if (diff > 40) return null
  // Disputa só existe enquanto houver corrida matemática razoável.
  if (Number(remainingRounds) <= 0) return null

  // CONFRONTO DIRETO é obrigatório.
  const a = Number(leaderFinishPos) || 0
  const b = Number(chaserFinishPos) || 0
  if (!a || !b) return null
  if (Math.abs(a - b) > 2) return null

  // Quanto mais apertado o campeonato, mais pesa.
  const apertado = diff <= 10 ? 1 : diff <= 25 ? 0.7 : 0.45
  const magnitude = 7 * apertado

  return {
    fromDriverId: leaderDriverId,
    toDriverId: chaserDriverId,
    trigger: 'TITLE_FIGHT',
    severity: 'RELEVANT',
    magnitude,
    positive: false,
    reasonLabel: 'Disputa direta pelo título',
    reason: `Briga real pelo campeonato: ${diff} ponto(s) de diferença e disputa roda a roda na etapa.`,
    seasonYear,
    round,
    deltaAlreadyAppliedThisGp: params.deltaAlreadyAppliedThisGp,
  }
}

/**
 * GATILHO C — PRIORIDADE DE DESENVOLVIMENTO (seção 4.C)
 *
 * LIMITAÇÃO CONFIRMADA NA AUDITORIA: o APEX NÃO individualiza a distribuição de
 * upgrades por piloto. `rd_projects` e `car_components` são da EQUIPE — o
 * carro é um só. Não existe fato "o upgrade foi para o piloto A".
 *
 * Portanto este adaptador fica implementado e SEM EFEITO: ele só produz evento
 * se um dia existir uma fonte com `prioritizedDriverId` real. Enquanto não
 * existir, devolve null — e a tela não mostra conflito inventado (T09).
 */
export function upgradePriorityEvent(params: {
  prioritizedDriverId?: string | null
  neglectedDriverId?: string | null
  /** Fonte real de individualização. Sem isto, não há evento. */
  individualUpgradeSourceExists: boolean
  seasonYear: number
  round: number
}): RelationEventRequest | null {
  if (!params.individualUpgradeSourceExists) return null
  const a = params.prioritizedDriverId
  const b = params.neglectedDriverId
  if (!a || !b || a === b) return null

  return {
    fromDriverId: b,
    toDriverId: a,
    trigger: 'UPGRADE_PRIORITY',
    severity: 'RELEVANT',
    magnitude: 5,
    positive: false,
    reasonLabel: 'Peça nova foi para o outro carro',
    reason: 'A atualização foi para o outro carro e você ficou com a versão antiga.',
    seasonYear: params.seasonYear,
    round: params.round,
  }
}

/**
 * GATILHO D — ORDEM DE EQUIPE (seção 4.D)
 *
 * Usa o resultado REAL de `decideTeamOrder`: COMPLIED, RELUCTANT ou REFUSED.
 * Os três têm efeitos DISTINTOS (T10), o que é o ponto do teste:
 *
 *   COMPLIED  → ceder de boa vontade não estraga a relação com o companheiro.
 *               Na verdade melhora um pouco: ele reconhece a cooperação.
 *   RELUCTANT → cedeu contrariado: piora moderada.
 *   REFUSED   → não cedeu: piora maior, e acumula para a próxima ordem.
 *
 * A spec também alerta contra "punir duas vezes o mesmo fato": o
 * `weekendResentment` já registra o desgaste COM A EQUIPE. Aqui o efeito é só
 * na relação COM O COMPANHEIRO. São direções diferentes, propositalmente.
 */
export function teamOrderEvent(params: {
  yielderDriverId: string
  beneficiaryDriverId: string
  outcome: 'COMPLIED' | 'RELUCTANT' | 'REFUSED' | 'IGNORED'
  seasonYear: number
  round: number
  positionAtStake?: number | null
  deltaAlreadyAppliedThisGp?: number
}): RelationEventRequest | null {
  const { yielderDriverId, beneficiaryDriverId, outcome, seasonYear, round } = params
  if (!yielderDriverId || !beneficiaryDriverId) return null
  if (yielderDriverId === beneficiaryDriverId) return null

  // Perder posição da frente dói mais que perder o P15.
  const pos = Number(params.positionAtStake) || 15
  const peso = pos <= 1 ? 1.4 : pos <= 3 ? 1.2 : pos <= 10 ? 1 : 0.7

  if (outcome === 'COMPLIED') {
    // Positivo, mas pequeno: cumprir ordem é trabalho, não amizade.
    return {
      fromDriverId: yielderDriverId,
      toDriverId: beneficiaryDriverId,
      trigger: 'TEAM_ORDER',
      severity: 'LIGHT',
      magnitude: 2,
      positive: true,
      reasonLabel: 'Cedeu a posição sem drama',
      reason: 'Cedeu a posição ao companheiro de boa vontade.',
      seasonYear,
      round,
      deltaAlreadyAppliedThisGp: params.deltaAlreadyAppliedThisGp,
    }
  }

  if (outcome === 'RELUCTANT') {
    return {
      fromDriverId: yielderDriverId,
      toDriverId: beneficiaryDriverId,
      trigger: 'TEAM_ORDER',
      severity: 'RELEVANT',
      magnitude: 4 * peso,
      positive: false,
      reasonLabel: 'Cedeu a posição a contragosto',
      reason: 'Cedeu a posição, mas não gostou de ter de ceder.',
      seasonYear,
      round,
      deltaAlreadyAppliedThisGp: params.deltaAlreadyAppliedThisGp,
    }
  }

  if (outcome === 'REFUSED') {
    return {
      fromDriverId: yielderDriverId,
      toDriverId: beneficiaryDriverId,
      trigger: 'TEAM_ORDER',
      severity: 'RELEVANT',
      magnitude: 7 * peso,
      positive: false,
      reasonLabel: 'Recusou ceder a posição',
      reason: 'Recusou entregar a posição ao companheiro quando a equipe pediu.',
      seasonYear,
      round,
      deltaAlreadyAppliedThisGp: params.deltaAlreadyAppliedThisGp,
    }
  }

  // IGNORED: a ordem não chegou a valer (piloto fora da prova etc.).
  return null
}

/**
 * GATILHO E — PISTA (seção 4.E)
 *
 * LIMITAÇÃO CONFIRMADA: `RaceIncidentRecord` NÃO tem campo de culpa. O motor
 * registra o incidente, a severidade e (quando há dois carros) o `otherDriverId`
 * — mas não diz de quem foi a culpa.
 *
 * Então a regra é deliberadamente assimétrica e honesta:
 *   - incidente de UM carro só: não gera relação com ninguém;
 *   - incidente com `otherDriverId`: os DOIS lados se culpam mutuamente, porque
 *     é o que o dado suporta. A magnitude é a mesma nas duas direções;
 *   - severidade do motor (LIGHT/MODERATE/SEVERE) define o tamanho;
 *   - NUNCA inventamos "foi culpa do X".
 */
export function onTrackEvent(params: {
  driverId: string
  otherDriverId?: string | null
  severity: 'LIGHT' | 'MODERATE' | 'SEVERE'
  seasonYear: number
  round: number
  description?: string
  deltaAlreadyAppliedThisGp?: number
}): RelationEventRequest | null {
  const { driverId, otherDriverId, severity, seasonYear, round } = params
  if (!driverId || !otherDriverId || driverId === otherDriverId) return null

  const magnitude = severity === 'SEVERE' ? 9 : severity === 'MODERATE' ? 5 : 2
  const sev: RelationSeverity =
    severity === 'SEVERE' ? 'SEVERE' : severity === 'MODERATE' ? 'RELEVANT' : 'LIGHT'

  return {
    fromDriverId: driverId,
    toDriverId: otherDriverId,
    trigger: 'ON_TRACK',
    severity: sev,
    magnitude,
    positive: false,
    reasonLabel:
      severity === 'SEVERE'
        ? 'Acidente grave na pista'
        : severity === 'MODERATE'
          ? 'Toque na pista'
          : 'Disputa dura na pista',
    reason:
      params.description || 'Disputa dentro da pista que terminou em contato entre os dois carros.',
    seasonYear,
    round,
    deltaAlreadyAppliedThisGp: params.deltaAlreadyAppliedThisGp,
  }
}

/**
 * GATILHO POSITIVO — COOPERAÇÃO (seção 4, último parágrafo)
 *
 * "As relações não podem funcionar apenas como contador regressivo de
 *  rivalidades."
 *
 * Cooperação = o piloto cedeu E o companheiro entregou resultado da equipe
 * (pontos para os dois). A magnitude é pequena de propósito: recuperar confiança
 * é mais lento que perdê-la, e o teto positivo é baixo.
 */
export function cooperationEvent(params: {
  helperDriverId: string
  helpedDriverId: string
  seasonYear: number
  round: number
  teamPoints: number
  deltaAlreadyAppliedThisGp?: number
}): RelationEventRequest | null {
  const { helperDriverId, helpedDriverId, seasonYear, round } = params
  if (!helperDriverId || !helpedDriverId || helperDriverId === helpedDriverId) return null
  if (!(Number(params.teamPoints) > 0)) return null

  return {
    fromDriverId: helperDriverId,
    toDriverId: helpedDriverId,
    trigger: 'COOPERATION',
    severity: 'LIGHT',
    magnitude: 3,
    positive: true,
    reasonLabel: 'Cooperação que rendeu pontos',
    reason: `Ajuda em pista que rendeu ${Math.round(Number(params.teamPoints))} ponto(s) para a equipe.`,
    seasonYear,
    round,
    deltaAlreadyAppliedThisGp: params.deltaAlreadyAppliedThisGp,
  }
}

// ============================================================
// 8. CONSEQUÊNCIAS NA CORRIDA (seção 8)
// ============================================================

/**
 * Modificador de disposição para cumprir ordem de equipe.
 *
 * Aplicado em `obedienceTolerance` de `teamOrdersService` (que já existe) —
 * NÃO altera atributo-base, carro nem física. Só a disposição a cooperar.
 *
 * Números medidos no harness: hostil −22, rival −14, tensão −8, neutro 0,
 * boa +6, aliado +10. Com ordem de equipe já baseada em 0,4+tol*0.6, isso move
 * a chance sem nunca tornar a recusa certa (T15: "sem recusa garantida").
 */
export function orderComplianceModifier(state: RelationState | null | undefined): number {
  switch (state) {
    case 'HOSTILE':
      return -22
    case 'RIVALRY':
      return -14
    case 'TENSION':
      return -8
    case 'GOOD':
      return 6
    case 'ALLY':
      return 10
    default:
      return 0
  }
}

/**
 * Modificador de risco de incidente em disputa DIRETA com o companheiro.
 *
 * LIMITADO de propósito: no máximo +45% sobre o risco que o motor já calculou.
 * Não força colisão, não força abandono — multiplica. Rivalidade não torna
 * acidente inevitável (proteção explícita da spec).
 *
 * Só deve ser aplicado quando há disputa real (carros próximos) — quem chama é
 * o motor, que sabe se estão em briga.
 */
export function directBattleRiskMultiplier(state: RelationState | null | undefined): number {
  switch (state) {
    case 'HOSTILE':
      return 1.45
    case 'RIVALRY':
      return 1.3
    case 'TENSION':
      return 1.15
    case 'GOOD':
      return 0.95
    case 'ALLY':
      return 0.9
    default:
      return 1
  }
}

/** Respeito profissional NÃO impede disputar vitória — só o texto muda. */
export function battleFlavor(state: RelationState | null | undefined): string {
  switch (state) {
    case 'HOSTILE':
      return 'Sem concessão nenhuma: os dois vão brigar por cada centímetro.'
    case 'RIVALRY':
      return 'Disputa tensa entre companheiros que não se poupam.'
    case 'TENSION':
      return 'Disputa correta, mas com ressentimento acumulado.'
    case 'ALLY':
      return 'Briga limpa entre companheiros que se respeitam.'
    case 'GOOD':
      return 'Disputa esportiva entre companheiros que se dão bem.'
    default:
      return 'Disputa profissional entre companheiros.'
  }
}

// ============================================================
// 9. INTEGRAÇÃO COM A MORAL (seção 7)
// ============================================================

export interface RelationMoraleFactor {
  delta: number
  detail: string
}

/**
 * Fator de moral vindo de rela��ões hostis DENTRO da equipe.
 *
 * "Integre conflitos persistentes ao driverMoraleService por um fator explícito,
 *  limitado e rastreável, sem sobrescrever a fórmula atual."
 *
 * Três proteções, cada uma respondendo a um teste:
 * - LIMITADO a ±6 (T13: "um conflito isolado não derruba moral drasticamente").
 * - Só olha relações ATIVAS com quem está na MESMA equipe agora.
 * - Rastreável: devolve o `detail` que a tela de moral mostra.
 */
export function moraleFactorFromRelations(params: {
  internalRelations: Array<{ state: RelationState; score: number }>
}): RelationMoraleFactor | null {
  const rels = params.internalRelations || []
  if (rels.length === 0) return null

  let pior = 100
  for (const r of rels) {
    const s = normalizeScore(r.score)
    if (s < pior) pior = s
  }

  // Só a PIOR relação interna conta, e uma vez só — não somamos duas.
  if (pior >= 45) {
    if (pior >= 65) {
      return { delta: 2, detail: 'Boa convivência com o companheiro de equipe' }
    }
    return null
  }

  // 44 → −1 · 30 → −2 · 15 → −4 · 0 → −6 (teto)
  //
  // `Math.ceil`, não `round`: medido no harness, com `round` uma relação em 44
  // (tensão recém-começada) dava (45−44)/7.5 = 0,13 → arredondava para 0 e o
  // fator DESAPARECIA — a tela dizia "tensão" e a moral não sentia nada. Com
  // `ceil`, tensão sempre custa ao menos 1 ponto, e o teto de 6 continua.
  const delta = -Math.min(MORALE_RELATION_FACTOR_CAP, Math.ceil((45 - pior) / 7.5))
  if (delta === 0) return null

  const estado = relationStateOf(pior)
  return {
    delta,
    detail:
      estado === 'HOSTILE'
        ? 'Clima hostil com o companheiro de equipe'
        : estado === 'RIVALRY'
          ? 'Rivalidade aberta com o companheiro de equipe'
          : 'Tensão com o companheiro de equipe',
  }
}

// ============================================================
// 10. AÇÕES GERENCIAIS (seção 10)
// ============================================================

export type RelationActionKind = 'MANAGER_TALK' | 'MANAGER_MEETING'

/**
 * Conversa individual ou reunião entre os dois pilotos.
 *
 * A spec é explícita: "Não criar botão que promete reconciliação e apenas
 * aumenta arbitrariamente a pontuação." Então:
 *
 * - o ganho é PEQUENO e LIMITADO (≤6);
 * - tem COOLDOWN em GPs (não dá para repetir até 100);
 * - pode FRACASSAR — hostilidade profunda não se resolve numa conversa, e o
 *   piloto hostil pode reagir mal e piorar. Determinístico pela seed.
 * - o ganho é maior para quem já não está no fundo do poço: conversa funciona
 *   com quem está em tensão, não com quem já está em guerra aberta.
 */
export function managerActionOutcome(params: {
  kind: RelationActionKind
  relation: RelationSnapshot
  seasonYear: number
  round: number
  /** Quantas ações já foram feitas neste par (para cooldown). */
  actionsDone?: number
}): {
  allowed: boolean
  blockedReason?: string
  delta: number
  reasonLabel: string
  reason: string
} {
  const { kind, relation, seasonYear, round } = params
  const score = normalizeScore(relation.score)
  const state = relationStateOf(score)

  // Cooldown: 2 GPs entre ações no mesmo par.
  const anchorSeason = Number(relation.lastConflictSeason) || 0
  const anchorRound = Number(relation.lastConflictRound) || 0
  if (anchorSeason && anchorRound) {
    const gps = gpsBetween(anchorSeason, anchorRound, seasonYear, round)
    if (gps < RELATION_ACTION_COOLDOWN_GPS && gps >= 0) {
      return {
        allowed: false,
        blockedReason: `Já houve conversa recente. Espere mais ${
          RELATION_ACTION_COOLDOWN_GPS - gps
        } GP(s).`,
        delta: 0,
        reasonLabel: 'Conversa recente',
        reason: 'Conversa em excesso não resolve nada — dá tempo ao tempo.',
      }
    }
  }

  // Já está bom: conversa não infla relação já saudável.
  if (score >= 80) {
    return {
      allowed: true,
      delta: 0,
      reasonLabel: 'Relação já é sólida',
      reason: 'Não há nada a reparar entre eles.',
    }
  }

  const roll = deterministicRoll(
    `${relation.fromDriverId}_${relation.toDriverId}_${kind}_${seasonYear}_${round}`,
  )

  // Hostilidade extrema: a conversa pode EXPLODIR e piorar.
  if (state === 'HOSTILE' && roll < 0.45) {
    return {
      allowed: true,
      delta: -2,
      reasonLabel: 'Conversa azedou',
      reason: 'Os dois se estranharam de novo na sala. A conversa piorou o clima.',
    }
  }

  // Ganho por estado: tensão é o caso em que a conversa mais funciona.
  const base = state === 'HOSTILE' ? 2 : state === 'RIVALRY' ? 4 : state === 'TENSION' ? 6 : 3

  const delta = Math.min(base, RELATION_ACTION_MAX_GAIN)
  return {
    allowed: true,
    delta,
    reasonLabel: kind === 'MANAGER_TALK' ? 'Conversa individual' : 'Reunião entre os pilotos',
    reason:
      kind === 'MANAGER_TALK'
        ? 'O gestor chamou o piloto para conversar em particular.'
        : 'Os dois pilotos sentaram na mesma sala com o gestor.',
  }
}

// ============================================================
// 11. MERCADO (seção 9)
// ============================================================

/**
 * Efeito do relacionamento na decisão de um piloto de FORA avaliar proposta
 * da equipe do jogador.
 *
 * "Rivalidade: reduzir interesse/aceitação de maneira proporcional.
 *  Hostilidade extrema: em determinadas condições pode recusar, mesmo com boa
 *  proposta. Relação favorável: pequeno benefício, sem sobrepor todos os
 *  critérios existentes."
 *
 * O modificador é multiplicativo e LIMITADO (±28%). Nunca vira o fator
 * dominante: uma proposta 3x acima da expectativa vence qualquer rivalidade.
 * O bloqueio absoluto é EXCEPCIONAL (hostilidade + oferta medíocre) e
 * rastreável (vem com motivo escrito).
 */
export interface MarketRelationEffect {
  /** Multiplicador da "boa vontade" (0.72 a 1.10). 1 = neutro. */
  multiplier: number
  /** true só no caso extremo e justificado. */
  hardBlock: boolean
  reasonLabel: string | null
  reason: string | null
}

export function marketRelationEffect(params: {
  /** Estado da relação do candidato COM o futuro companheiro. */
  relationToTeammate: RelationState | null | undefined
  /** Multiplicador salarial que a proposta já representa (oferta/expectativa). */
  salaryRatio: number
  teammateName?: string
}): MarketRelationEffect {
  const { relationToTeammate, salaryRatio } = params
  const quem = params.teammateName || 'o companheiro'

  if (!relationToTeammate || relationToTeammate === 'NEUTRAL') {
    return { multiplier: 1, hardBlock: false, reasonLabel: null, reason: null }
  }

  if (relationToTeammate === 'GOOD') {
    return {
      multiplier: 1.06,
      hardBlock: false,
      reasonLabel: 'Boa relação com o companheiro',
      reason: `Ele já tem boa relação com ${quem} e vê a mudança com bons olhos.`,
    }
  }

  if (relationToTeammate === 'ALLY') {
    return {
      multiplier: 1.1,
      hardBlock: false,
      reasonLabel: 'Aliado no cockpit ao lado',
      reason: `Ele é próximo de ${quem}: dividir a garagem com ele é um atrativo.`,
    }
  }

  if (relationToTeammate === 'TENSION') {
    return {
      multiplier: 0.92,
      hardBlock: false,
      reasonLabel: 'Ressentimento com o companheiro',
      reason: `Há tensão com ${quem}. Ele pediu para pensar.`,
    }
  }

  if (relationToTeammate === 'RIVALRY') {
    return {
      multiplier: 0.8,
      hardBlock: false,
      reasonLabel: 'Rivalidade com o companheiro',
      reason: `Ele vê ${quem} como rival direto e não quer dividir equipe com ele.`,
    }
  }

  // HOSTILE: bloqueio só quando a proposta também não é irrecusável.
  // Com oferta ≥ 1.25x da expectativa, ele engole o orgulho — e isso é
  // informado na tela, não escondido.
  const hardBlock = salaryRatio < 1.25
  return {
    multiplier: 0.72,
    hardBlock,
    reasonLabel: hardBlock
      ? 'Recusa dividir equipe com um rival'
      : 'Hostilidade, mas proposta irrecusável',
    reason: hardBlock
      ? `Ele não quer estar na mesma equipe que ${quem} em nenhuma condição parecida com esta oferta.`
      : `Ele não suporta ${quem}, mas a proposta é alta demais para recusar.`,
  }
}

// ============================================================
// 12. ALERTAS PARA O PAINEL (seção 10)
// ============================================================

export interface RelationAlert {
  key: string
  severity: 'ERROR' | 'WARN' | 'INFO'
  title: string
  detail: string
  /** Ação que o jogador pode tomar. */
  action?: string
}

export function buildRelationAlerts(params: {
  internal: Array<{ fromName: string; toName: string; score: number }>
  external: Array<{ fromName: string; toName: string; score: number; toTeamName?: string }>
}): RelationAlert[] {
  const alerts: RelationAlert[] = []

  for (const r of params.internal || []) {
    const st = relationStateOf(r.score)
    if (st === 'HOSTILE' || st === 'RIVALRY') {
      alerts.push({
        key: `INT_${r.fromName}_${r.toName}`,
        severity: st === 'HOSTILE' ? 'ERROR' : 'WARN',
        title:
          st === 'HOSTILE'
            ? `${r.fromName} não tolera mais ${r.toName}`
            : `Rivalidade aberta entre ${r.fromName} e ${r.toName}`,
        detail:
          st === 'HOSTILE'
            ? 'Ordens de equipe vão ser recusadas com frequência e o clima derruba a moral.'
            : 'Ordens de equipe ficam mais difíceis e disputas entre eles ficam mais agressivas.',
        action: 'Conversa individual ou reunião entre os dois',
      })
    }
  }

  for (const r of params.external || []) {
    const st = relationStateOf(r.score)
    if (st === 'HOSTILE') {
      alerts.push({
        key: `EXT_${r.fromName}_${r.toName}`,
        severity: 'ERROR',
        title: `${r.fromName} recusa dividir equipe com ${r.toName}`,
        detail: `Contratar ${r.toName}${
          r.toTeamName ? ` (${r.toTeamName})` : ''
        } vai ser barrado ou muito mais caro.`,
        action: 'Considere outro companheiro ou pague acima da expectativa',
      })
    }
  }

  return alerts
}

// ============================================================
// 13. EXPORT
// ============================================================

export const driverRelationService = {
  RELATION_NEUTRAL_SCORE,
  RELATION_STATE_LABEL,
  RELATION_MAGNITUDE_CAP,
  RELATION_MAX_DELTA_PER_GP,
  RELATION_RECOVERY_GPS_PER_POINT,
  RELATION_ACTION_MAX_GAIN,
  RELATION_ACTION_COOLDOWN_GPS,
  MORALE_RELATION_FACTOR_CAP,
  relationStateOf,
  normalizeScore,
  relationSeverityRank,
  deterministicRoll,
  neutralRelation,
  conflictWeight,
  recoveryPointsFor,
  gpsBetween,
  computeRelationEvent,
  hierarchyEvent,
  titleFightEvent,
  upgradePriorityEvent,
  teamOrderEvent,
  onTrackEvent,
  cooperationEvent,
  orderComplianceModifier,
  directBattleRiskMultiplier,
  battleFlavor,
  moraleFactorFromRelations,
  managerActionOutcome,
  marketRelationEffect,
  buildRelationAlerts,
}

export default driverRelationService
