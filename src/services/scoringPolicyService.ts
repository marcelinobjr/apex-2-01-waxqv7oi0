/**
 * scoringPolicyService — Política de Pontuação Parametrizável (ENTREGA-01)
 *
 * PROBLEMA QUE ESTE SERVIÇO RESOLVE
 * ---------------------------------
 * A pontuação estava escrita à mão em QUATRO lugares independentes, todos com
 * os mesmos números literais:
 *
 *   src/services/raceEngine.ts ............... fiaPointsScale = [25,18,...] (linha ~999)
 *   src/services/raceInteractiveEngine.ts .... FIA_POINTS_SCALE / FIA_SPRINT_POINTS_SCALE (872-873)
 *   src/services/resultAuthorityService.ts ... FIA_RACE_POINTS / FIA_SPRINT_POINTS (170-171)
 *   src/services/seasonStandingsAccumulator.ts (lê `points` já apurado)
 *
 * Consequência medida: um regulamento alternativo (por exemplo a Carreira Rápida
 * 2026, sem bônus de volta rápida) não tinha como existir — os números estavam
 * no código, não no snapshot congelado da carreira (`careers.rules_frozen`).
 *
 * CONTRATO
 * --------
 * Este serviço é a ÚNICA fonte da tabela de pontos. Ele lê um `ScoringPolicy`
 * derivado do ruleset congelado e responde:
 *   - quantos pontos vale cada posição no GP e na Sprint;
 *   - se há bônus de pole e de volta rápida, e quanto valem;
 *   - qual tabela aplicar quando a prova é interrompida (FIA Art. A2.2.1).
 *
 * REGRA DE OURO (preservação de carreiras existentes)
 * ---------------------------------------------------
 * `resolveScoringPolicy` devolve EXATAMENTE o comportamento histórico quando o
 * snapshot não traz política explícita. Nenhuma carreira existente muda de
 * pontuação: quem não tem `scoring_policy`, recebe o padrão FIA 2026 com bônus
 * de volta rápida e sem bônus de pole — que é o que o motor já fazia.
 */

/**
 * Política de pontuação de um campeonato.
 * É serializável: vai inteira para `careers.rules_frozen.scoring_policy`.
 */
export interface ScoringPolicy {
  /** Identificador legível da política, gravado junto ao snapshot. */
  id: string
  /** Pontos por posição no GP, do 1º ao último que pontua. */
  gpPoints: number[]
  /** Pontos por posição na Sprint, do 1º ao último que pontua. */
  sprintPoints: number[]
  /** Bônus por pole position (0 = desabilitado). */
  poleBonus: number
  /** Bônus por volta mais rápida (0 = desabilitado). */
  fastestLapBonus: number
  /**
   * Se o bônus de volta rápida exige o piloto terminar entre os que pontuam.
   * Regulamento FIA: o ponto só existe dentro do Top 10.
   */
  fastestLapRequiresPoints: boolean
  /** Se a Sprint distribui pontos. */
  sprintEnabled: boolean
  /**
   * Tabelas de prova interrompida (FIA Art. A2.2.1), por faixa de distância.
   * Array vazio = usar a tabela de GP normal.
   */
  suspendedRaceScales: {
    under25: number[]
    from25to50: number[]
    from50to75: number[]
    from75plus: number[]
  }
  /** Voltas verdes consecutivas mínimas para atribuir pontos (FIA: 2). */
  minConsecutiveGreenLaps: number
}

/**
 * Política FIA 2026 — o comportamento que o motor já tinha.
 * Usada como padrão para qualquer snapshot sem política explícita.
 */
export const FIA_2026_SCORING_POLICY: ScoringPolicy = {
  id: 'FIA_2026',
  gpPoints: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1],
  sprintPoints: [8, 7, 6, 5, 4, 3, 2, 1],
  poleBonus: 0,
  // DECISÃO DO PROPRIETÁRIO (Entrega 2): a política FIA 2026 NÃO concede bônus
  // de volta rápida. Carreiras antigas continuam com o +1 porque ele é
  // reconstruído do snapshot delas (`pointsForFastestLap: true`), não daqui —
  // ver o caminho (2) de `resolveScoringPolicy`. Nenhum resultado antigo muda.
  fastestLapBonus: 0,
  fastestLapRequiresPoints: true,
  sprintEnabled: true,
  suspendedRaceScales: {
    under25: [6, 4, 3, 2, 1],
    from25to50: [13, 10, 8, 6, 5, 4, 3, 2, 1],
    from50to75: [19, 14, 12, 10, 8, 6, 4, 3, 2, 1],
    from75plus: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1],
  },
  minConsecutiveGreenLaps: 2,
}

/**
 * Política da Carreira Rápida 2026 — decisão já aprovada pelo proprietário.
 * GP 25..1, Sprint 8..1, SEM bônus de pole e SEM bônus de volta rápida.
 */
export const RAPID_CAREER_2026_SCORING_POLICY: ScoringPolicy = {
  ...FIA_2026_SCORING_POLICY,
  id: 'RAPID_2026',
  poleBonus: 0,
  fastestLapBonus: 0,
}

/**
 * Política FIA HISTÓRICA — o comportamento do APEX 2.0, com o ponto de volta
 * rápida.
 *
 * Existe por um motivo específico e ela não é "a política FIA 2026": é o
 * fallback dos caminhos de código que rodam SEM política (nem toda chamada de
 * `simulateRace` passa uma). Usar `FIA_2026_SCORING_POLICY` nesses caminhos
 * tiraria 1 ponto de corridas de carreiras antigas — exatamente o que o
 * proprietário proibiu ("preservar o comportamento legado sem modificar
 * snapshots ou resultados antigos").
 *
 * Regra: código NOVO sempre passa política explícita. Sem política, vale o
 * legado.
 */
export const LEGACY_FIA_2026_SCORING_POLICY: ScoringPolicy = {
  ...FIA_2026_SCORING_POLICY,
  id: 'FIA_2026_LEGACY',
  fastestLapBonus: 1,
}

/** Faixas de distância percorrida pelo líder, para prova interrompida. */
export type SuspendedRaceTier = 'under25' | 'from25to50' | 'from50to75' | 'from75plus'

/**
 * Classifica a distância completada pelo líder na faixa regulamentar.
 *
 * FIA Art. A2.2.1: as faixas são [>=2 voltas e <25%), [>=25% e <50%),
 * [>=50% e <75%) e [>=75%]. Os limites são percentuais da distância PREVISTA.
 */
export function resolveSuspendedRaceTier(
  completedLaps: number,
  scheduledLaps: number,
): SuspendedRaceTier {
  if (scheduledLaps <= 0) return 'under25'
  const pct = (completedLaps / scheduledLaps) * 100
  if (pct >= 75) return 'from75plus'
  if (pct >= 50) return 'from50to75'
  if (pct >= 25) return 'from25to50'
  return 'under25'
}

/**
 * Tabela de pontos aplicável a uma prova interrompida sem retomada.
 *
 * A FIA exige DUAS voltas completas e consecutivas sem Safety Car/VSC para
 * atribuir QUALQUER ponto. Abaixo disso a tabela devolvida é vazia — e quem
 * chama deve distribuir zero.
 */
export function resolveSuspendedRaceScale(
  policy: ScoringPolicy,
  completedLaps: number,
  scheduledLaps: number,
  greenLapsCompleted: number,
): number[] {
  if (greenLapsCompleted < policy.minConsecutiveGreenLaps) return []
  const tier = resolveSuspendedRaceTier(completedLaps, scheduledLaps)
  const scale = policy.suspendedRaceScales[tier]
  return Array.isArray(scale) && scale.length > 0 ? scale : []
}

/**
 * Deriva a política a partir do snapshot congelado da carreira.
 *
 * Precedência — e é isto que preserva as carreiras existentes:
 *   1. `rules_frozen.scoring_policy`, quando presente (carreira nova);
 *   2. regras históricas em `rules_frozen` (scoringSystem + pointsForFastestLap),
 *      quando presentes e a política explícita não existe;
 *   3. FIA 2026 padrão.
 *
 * O caminho (2) existe porque carreiras criadas antes desta entrega gravaram
 * `scoringSystem: '25-18-15-12-10-8-6-4-2-1'` e `pointsForFastestLap: true`.
 * Lendo esses dois campos, a pontuação delas continua idêntica byte a byte.
 */
export function resolveScoringPolicy(frozenRules: unknown): ScoringPolicy {
  if (!frozenRules || typeof frozenRules !== 'object') return FIA_2026_SCORING_POLICY
  const rules = frozenRules as Record<string, unknown>

  const explicit = rules.scoring_policy
  if (explicit && typeof explicit === 'object') {
    const p = explicit as Partial<ScoringPolicy>
    if (Array.isArray(p.gpPoints) && p.gpPoints.length > 0) {
      return {
        ...FIA_2026_SCORING_POLICY,
        ...p,
        gpPoints: p.gpPoints,
        sprintPoints:
          Array.isArray(p.sprintPoints) && p.sprintPoints.length > 0
            ? p.sprintPoints
            : FIA_2026_SCORING_POLICY.sprintPoints,
        suspendedRaceScales: p.suspendedRaceScales || FIA_2026_SCORING_POLICY.suspendedRaceScales,
      } as ScoringPolicy
    }
  }

  // (2) Regras históricas.
  const policy: ScoringPolicy = { ...FIA_2026_SCORING_POLICY }

  if (typeof rules.scoringSystem === 'string') {
    const parsed = parseScoringSystem(rules.scoringSystem)
    if (parsed.length > 0) policy.gpPoints = parsed
  }

  if (typeof rules.sprintScoringSystem === 'string') {
    const parsed = parseScoringSystem(rules.sprintScoringSystem)
    if (parsed.length > 0) policy.sprintPoints = parsed
  }

  // Histórico: `pointsForFastestLap` e `sprintPointsForFastestLap` controlam o bônus.
  if (rules.pointsForFastestLap === false) {
    policy.fastestLapBonus = 0
  } else if (rules.pointsForFastestLap === true) {
    policy.fastestLapBonus = 1
  }
  // A Sprint nunca deu bônus de volta rápida no APEX 2.0 (campo sempre false).
  // O bônus de pole também nunca existiu — logo o histórico é 0.

  if (typeof rules.minConsecutiveGreenLaps === 'number') {
    policy.minConsecutiveGreenLaps = rules.minConsecutiveGreenLaps
  }

  const scales: Partial<ScoringPolicy['suspendedRaceScales']> = {}
  if (Array.isArray(rules.suspendedRacePointsScaleUnder25)) {
    scales.under25 = rules.suspendedRacePointsScaleUnder25 as number[]
  }
  if (Array.isArray(rules.suspendedRacePointsScale25To50)) {
    scales.from25to50 = rules.suspendedRacePointsScale25To50 as number[]
  }
  if (Array.isArray(rules.suspendedRacePointsScale50To75)) {
    scales.from50to75 = rules.suspendedRacePointsScale50To75 as number[]
  }
  if (Array.isArray(rules.suspendedRacePointsScale75Plus)) {
    scales.from75plus = rules.suspendedRacePointsScale75Plus as number[]
  }
  if (Object.keys(scales).length > 0) {
    policy.suspendedRaceScales = { ...policy.suspendedRaceScales, ...scales }
  }

  return policy
}

/**
 * Converte a notação canônica '25-18-15-12-10-8-6-4-2-1' em array.
 * Devolve [] para entrada inválida (nunca lança: um snapshot corrompido não
 * pode derrubar a apuração de uma corrida).
 */
export function parseScoringSystem(text: string): number[] {
  if (!text || typeof text !== 'string') return []
  const parts = text.split('-').map((p) => Number(p.trim()))
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return []
  return parts
}

/** Serializa um array de pontos para a notação canônica. */
export function formatScoringSystem(points: number[]): string {
  return points.join('-')
}

export interface AwardContext {
  /** 'RACE' para o GP, 'SPRINT' para a corrida curta. */
  sessionType: 'RACE' | 'SPRINT'
  /** Posição final (1 = primeiro). */
  position: number
  /** Se o piloto foi classificado (regra dos 90% / não-DNS). */
  classified: boolean
  /** Se este piloto fez a pole. */
  isPoleSitter?: boolean
  /** Se este piloto fez a volta mais rápida. */
  isFastestLap?: boolean
  /** Prova interrompida sem retomada. */
  suspended?: {
    completedLaps: number
    scheduledLaps: number
    greenLapsCompleted: number
  }
}

/**
 * Calcula os pontos de um piloto segundo a política.
 *
 * É a função que substitui os quatro blocos hardcoded. Devolve também de onde
 * veio o bônus, para a UI e o recibo poderem explicar o número.
 */
export function computeDriverPoints(
  policy: ScoringPolicy,
  ctx: AwardContext,
): { points: number; basePoints: number; poleBonus: number; fastestLapBonus: number } {
  const zero = { points: 0, basePoints: 0, poleBonus: 0, fastestLapBonus: 0 }
  if (!ctx.classified) return zero

  const isSprint = ctx.sessionType === 'SPRINT'
  if (isSprint && !policy.sprintEnabled) return zero

  let scale: number[]
  if (ctx.suspended) {
    scale = resolveSuspendedRaceScale(
      policy,
      ctx.suspended.completedLaps,
      ctx.suspended.scheduledLaps,
      ctx.suspended.greenLapsCompleted,
    )
    // Prova interrompida sem voltas verdes suficientes => zero pontos.
    if (scale.length === 0) return zero
  } else {
    scale = isSprint ? policy.sprintPoints : policy.gpPoints
  }

  const basePoints = ctx.position >= 1 && ctx.position <= scale.length ? scale[ctx.position - 1] : 0

  // O bônus de volta rápida da FIA só existe para quem já pontua.
  const dentroDaZona = basePoints > 0
  const fastestLapBonus =
    !isSprint && policy.fastestLapBonus > 0 && ctx.isFastestLap
      ? policy.fastestLapRequiresPoints
        ? dentroDaZona
          ? policy.fastestLapBonus
          : 0
        : policy.fastestLapBonus
      : 0

  // O bônus de pole é independente da posição de chegada, quando habilitado.
  const poleBonus = !isSprint && policy.poleBonus > 0 && ctx.isPoleSitter ? policy.poleBonus : 0

  return {
    points: basePoints + fastestLapBonus + poleBonus,
    basePoints,
    poleBonus,
    fastestLapBonus,
  }
}

/**
 * Aplica a política a uma classificação inteira já ordenada.
 *
 * Devolve `pointsDistributed` no formato que o resto do jogo consome, o que
 * permite trocar as quatro implementações hardcoded por uma só chamada, sem
 * mudar o formato do dado gravado.
 */
export function distributePoints(
  policy: ScoringPolicy,
  sessionType: 'RACE' | 'SPRINT',
  ordered: Array<{
    driverId: string
    classified: boolean
    isPoleSitter?: boolean
    isFastestLap?: boolean
  }>,
  suspended?: AwardContext['suspended'],
): Record<string, number> {
  const out: Record<string, number> = {}
  ordered.forEach((entry, index) => {
    const { points } = computeDriverPoints(policy, {
      sessionType,
      position: index + 1,
      classified: entry.classified,
      isPoleSitter: entry.isPoleSitter,
      isFastestLap: entry.isFastestLap,
      suspended,
    })
    if (points > 0) out[entry.driverId] = points
  })
  return out
}
