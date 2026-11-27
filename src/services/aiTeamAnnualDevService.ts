/**
 * APEX GP MANAGER 2.0 — AI-TEAM-ANNUAL-DEV-01
 *
 * Serviço canônico de evolução e declínio anual do desempenho técnico das equipes controladas pela IA.
 * Executado estritamente durante a transição anual de temporada (closeAndTransitionSeason).
 *
 * Invariantes rígidos:
 * 1. SEM RUBBER BANDING: Nenhuma equipe ganha bônus automático por terminar atrás. Posição anterior
 *    apenas influencia a postura de risco/investimento, sem garantia de ganho.
 * 2. DETERMINÍSTICO: PRNG mulberry32 com seed "careerId:seasonYear:teamId". Mesmo seed -> mesmo resultado.
 * 3. IDEMPOTENTE: Recibo canônico "AI_TEAM_ANNUAL_DEV_{careerId}_{year}". Rerun não reaplica.
 * 4. APENAS EQUIPES IA ATIVAS: Equipe do jogador (managed_team_id) permanece 100% intocada.
 *    Equipes removidas da grade não desenvolvem; equipes novas estreantes entram com baseline padrão sem dev retroativo.
 * 5. SOLVÊNCIA & FINANÇAS: Integrado com aiSolvencyService. Equipes HEALTHY investem normal/agressivo;
 *    WATCH é conservadora; DISTRESSED/RECOVERY reduzem ou congelam P&D; FAILED não evolui.
 * 6. RESULTADOS PLAU SÍVEIS: Melhoria, estagnação ou regressão técnica (erro de conceito/projeto).
 *    Limites anuais: ganho normal [0, +3%], excepcional até +5%; regressão normal [-2%, 0], erro grave até -3%.
 * 7. MULTI-ÁREA: Atributos canônicos de carBaseline (aeroDownforce, aeroEfficiency, mechanicalGrip,
 *    chassisBalance, brakingPerformance, tyrePreservation, thermalManagement, chassisReliability).
 */

import type { Team, CarBaseline } from '@/data/game'
import { teams } from '@/data/game'
import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import {
  type AiFinancialStatus,
  type AiTeamWallet,
  evaluateAiFinancialStatus,
  authorizeAndDebitAiExpense,
} from '@/services/aiSolvencyService'

export type AiTeamDevReasonCode =
  | 'AGGRESSIVE_DEVELOPMENT'
  | 'NORMAL_DEVELOPMENT'
  | 'CONSERVATIVE_DEVELOPMENT'
  | 'TECHNICAL_BREAKTHROUGH'
  | 'TECHNICAL_STAGNATION'
  | 'CONCEPT_MISS'
  | 'FINANCIAL_PRESSURE'
  | 'RECOVERY_MODE'

export interface AiTeamAnnualDevSnapshot {
  teamId: string
  teamName: string
  seasonYear: number
  beforeBaseline: CarBaseline
  afterBaseline: CarBaseline
  deltas: Record<keyof CarBaseline, number>
  averageBefore: number
  averageAfter: number
  averageDelta: number
  investmentLevel: 'HIGH' | 'NORMAL' | 'LOW' | 'FROZEN'
  investmentCostUsd: number
  efficiency: number // 0.5 a 1.5
  financialStatus: AiFinancialStatus
  finishPosition?: number
  reasons: AiTeamDevReasonCode[]
  reasonSummary: string
  appliedAt: string
}

export const CANONICAL_CAR_BASELINE_KEYS: Array<keyof CarBaseline> = [
  'aeroDownforce',
  'aeroEfficiency',
  'mechanicalGrip',
  'chassisBalance',
  'brakingPerformance',
  'tyrePreservation',
  'thermalManagement',
  'chassisReliability',
]

/**
 * PRNG determinístico mulberry32
 */
function createSeededRandom(seedStr: string): () => number {
  let h = 0
  for (let i = 0; i < seedStr.length; i++) {
    h = (Math.imul(31, h) + seedStr.charCodeAt(i)) | 0
  }
  let a = h >>> 0
  return function () {
    let t = (a += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Calcula a média ponderada do carBaseline
 */
export function calculateCarBaselineAverage(baseline: CarBaseline): number {
  const sum = CANONICAL_CAR_BASELINE_KEYS.reduce((acc, k) => acc + (baseline[k] ?? 70), 0)
  return Math.round((sum / CANONICAL_CAR_BASELINE_KEYS.length) * 10) / 10
}

/**
 * Obtém o carBaseline atual da equipe considerando overrides persistidos no contracts_ledger
 */
export function getTeamCurrentCarBaseline(
  team: Team,
  careerState?: CareerStateRecord | null,
): CarBaseline {
  const overrides = (careerState?.contracts_ledger as any)?.teamBaselinesOverride?.[team.id]
  if (overrides) {
    return {
      aeroDownforce: overrides.aeroDownforce ?? team.carBaseline.aeroDownforce,
      aeroEfficiency: overrides.aeroEfficiency ?? team.carBaseline.aeroEfficiency,
      mechanicalGrip: overrides.mechanicalGrip ?? team.carBaseline.mechanicalGrip,
      chassisBalance: overrides.chassisBalance ?? team.carBaseline.chassisBalance,
      brakingPerformance: overrides.brakingPerformance ?? team.carBaseline.brakingPerformance,
      tyrePreservation: overrides.tyrePreservation ?? team.carBaseline.tyrePreservation,
      thermalManagement: overrides.thermalManagement ?? team.carBaseline.thermalManagement,
      chassisReliability: overrides.chassisReliability ?? team.carBaseline.chassisReliability,
    }
  }
  return { ...team.carBaseline }
}

/**
 * Determina o Tier competitivo de uma equipe pelo carBaseline original ou posição
 */
export function resolveTeamTier(team: Team): 'TOP_TIER' | 'MIDFIELD_TIER' | 'SMALL_TIER' {
  const avg = calculateCarBaselineAverage(team.carBaseline)
  if (avg >= 88) return 'TOP_TIER'
  if (avg >= 80) return 'MIDFIELD_TIER'
  return 'SMALL_TIER'
}

/**
 * Calcula a evolução e declínio anual para UMA equipe de IA específica
 */
export function computeAiTeamAnnualDevelopment(params: {
  team: Team
  careerId: string
  seasonYear: number
  careerState?: CareerStateRecord | null
  finishPosition?: number // 1 a 11 (ou total de equipes)
  wallet?: AiTeamWallet
}): {
  snapshot: AiTeamAnnualDevSnapshot
  updatedBaseline: CarBaseline
  updatedWallet?: AiTeamWallet
  hasChanges: boolean
} {
  const { team, careerId, seasonYear, careerState, finishPosition, wallet } = params
  const rng = createSeededRandom(`${careerId}:${seasonYear}:${team.id}`)

  const beforeBaseline = getTeamCurrentCarBaseline(team, careerState)
  const currentAvg = calculateCarBaselineAverage(beforeBaseline)
  const tier = resolveTeamTier(team)

  // 1. Solvência financeira
  const financialStatus: AiFinancialStatus = wallet?.financialStatus || 'HEALTHY'
  const cash = wallet?.cashBalance ?? 25_000_000

  // 2. Determinação de postura de investimento (investmentLevel) e custo
  let investmentLevel: 'HIGH' | 'NORMAL' | 'LOW' | 'FROZEN' = 'NORMAL'
  let estimatedCostUsd = 0

  if (financialStatus === 'FAILED' || wallet?.underAdministration) {
    investmentLevel = 'FROZEN'
    estimatedCostUsd = 0
  } else if (financialStatus === 'RECOVERY' || financialStatus === 'INSOLVENT') {
    investmentLevel = 'LOW'
    estimatedCostUsd = 1_500_000
  } else if (financialStatus === 'DISTRESSED') {
    investmentLevel = 'LOW'
    estimatedCostUsd = 2_000_000
  } else if (financialStatus === 'WATCH') {
    investmentLevel = 'NORMAL'
    estimatedCostUsd = 4_000_000
  } else {
    // HEALTHY: Equipes de fundo com caixa alto podem ser agressivas; Top teams investem forte
    const isBackmarker = typeof finishPosition === 'number' && finishPosition >= 8
    const hasStrongCash = cash >= 35_000_000

    if (isBackmarker && hasStrongCash && rng() > 0.35) {
      investmentLevel = 'HIGH'
      estimatedCostUsd = 9_000_000
    } else if (tier === 'TOP_TIER' && cash >= 40_000_000 && rng() > 0.4) {
      investmentLevel = 'HIGH'
      estimatedCostUsd = 10_000_000
    } else {
      investmentLevel = 'NORMAL'
      estimatedCostUsd = 5_000_000
    }
  }

  // 3. Eficiência técnica e infraestrutura (facilities)
  // facilities variam de 1 a 5. Média de instalações da equipe
  const facValues = Object.values(team.facilities || {})
  const avgFac =
    facValues.length > 0 ? facValues.reduce((a, b) => a + b, 0) / facValues.length : 3.5
  const facFactor = 0.8 + (avgFac / 5) * 0.4 // 0.88 a 1.2

  // Eficiência técnica determinística
  const baseEfficiency = 0.85 + rng() * 0.3 // 0.85 a 1.15
  const efficiency = Math.round(baseEfficiency * facFactor * 100) / 100

  // 4. Riscos de erro de conceito / projeto (CONCEPT_MISS)
  // Top teams que arriscam demais podem errar projeto
  // Equipes congeladas/crise sofrem estagnação ou regressão por falta de peças
  const reasons: AiTeamDevReasonCode[] = []
  let conceptMiss = false
  let breakthrough = false

  const missRoll = rng()
  if (investmentLevel === 'FROZEN') {
    reasons.push('FINANCIAL_PRESSURE')
  } else if (investmentLevel === 'LOW') {
    reasons.push(financialStatus === 'RECOVERY' ? 'RECOVERY_MODE' : 'FINANCIAL_PRESSURE')
    if (missRoll < 0.25) conceptMiss = true
  } else if (investmentLevel === 'HIGH') {
    reasons.push('AGGRESSIVE_DEVELOPMENT')
    // Investimento agressivo: 18% de chance de erro de conceito, 25% de breakthrough
    if (missRoll < 0.18) {
      conceptMiss = true
      reasons.push('CONCEPT_MISS')
    } else if (missRoll > 0.72) {
      breakthrough = true
      reasons.push('TECHNICAL_BREAKTHROUGH')
    }
  } else {
    reasons.push(financialStatus === 'WATCH' ? 'CONSERVATIVE_DEVELOPMENT' : 'NORMAL_DEVELOPMENT')
    // Investimento normal: 12% erro de conceito, 12% breakthrough
    if (missRoll < 0.12) {
      conceptMiss = true
      reasons.push('CONCEPT_MISS')
    } else if (missRoll > 0.88) {
      breakthrough = true
      reasons.push('TECHNICAL_BREAKTHROUGH')
    }
  }

  // 5. Cálculo dos Deltas por Atributo Técnico (granular)
  // Limites regulamentares:
  // Ganho normal 0% a +3% (0 a +3 pts)
  // Ganho forte até +5% (até +5 pts excepcional)
  // Regressão normal 0% a -2% (-2 a 0 pts)
  // Regressão forte até -3% (-3 pts excepcional)
  const deltas: Record<keyof CarBaseline, number> = {
    aeroDownforce: 0,
    aeroEfficiency: 0,
    mechanicalGrip: 0,
    chassisBalance: 0,
    brakingPerformance: 0,
    tyrePreservation: 0,
    thermalManagement: 0,
    chassisReliability: 0,
  }

  // Foco aerodinâmico vs chassi por equipe
  const aeroBias = (rng() - 0.5) * 1.5
  const chassisBias = -aeroBias * 0.5

  for (const key of CANONICAL_CAR_BASELINE_KEYS) {
    const attrRng = rng()
    let delta = 0

    if (investmentLevel === 'FROZEN') {
      // Equipe quebrada/intervenção: estagnação ou leve perda de competitividade relativa (-2 a 0)
      delta = attrRng < 0.4 ? -1 : attrRng < 0.1 ? -2 : 0
    } else if (conceptMiss) {
      // Erro de conceito: perda de -1 a -3 pontos em áreas de performance
      if (key === 'aeroDownforce' || key === 'aeroEfficiency' || key === 'mechanicalGrip') {
        delta = attrRng < 0.35 ? -3 : attrRng < 0.7 ? -2 : -1
      } else {
        delta = attrRng < 0.3 ? -1 : 0
      }
    } else if (breakthrough) {
      // Salto técnico: ganho de +2 a +5 pontos
      const isPriorityKey =
        key === 'aeroDownforce' || key === 'aeroEfficiency' || key === 'chassisBalance'
      if (isPriorityKey) {
        delta = attrRng > 0.7 ? 5 : attrRng > 0.3 ? 4 : 3
      } else {
        delta = attrRng > 0.5 ? 2 : 1
      }
    } else {
      // Desenvolvimento padrão ou conservador
      const baseGain = investmentLevel === 'HIGH' ? 2 : investmentLevel === 'NORMAL' ? 1.2 : 0.4
      const modifiedGain = baseGain * efficiency + (key.startsWith('aero') ? aeroBias : chassisBias)

      if (modifiedGain <= 0.2) {
        delta = attrRng < 0.25 ? -1 : 0
      } else if (modifiedGain <= 1.0) {
        delta = attrRng > 0.4 ? 1 : 0
      } else if (modifiedGain <= 2.2) {
        delta = attrRng > 0.75 ? 2 : attrRng > 0.2 ? 1 : 0
      } else {
        delta = attrRng > 0.7 ? 3 : attrRng > 0.25 ? 2 : 1
      }
    }

    // Teto de saturação: carros já no limite (ex: > 94) têm mais dificuldade de evoluir
    const currentVal = beforeBaseline[key] ?? 70
    if (currentVal >= 93 && delta > 1) {
      delta = 1
    } else if (currentVal >= 96 && delta > 0) {
      delta = attrRng > 0.8 ? 1 : 0
    }

    // Clamping estrito do delta: entre -3 e +5
    deltas[key] = Math.max(-3, Math.min(5, Math.round(delta)))
  }

  // 6. Aplicar os deltas no baseline com teto canônico [50, 99]
  const updatedBaseline: CarBaseline = { ...beforeBaseline }
  let anyChanged = false

  for (const key of CANONICAL_CAR_BASELINE_KEYS) {
    const oldVal = beforeBaseline[key] ?? 70
    const newVal = Math.max(50, Math.min(99, oldVal + deltas[key]))
    deltas[key] = newVal - oldVal
    updatedBaseline[key] = newVal
    if (deltas[key] !== 0) anyChanged = true
  }

  const afterAvg = calculateCarBaselineAverage(updatedBaseline)
  const averageDelta = Math.round((afterAvg - currentAvg) * 10) / 10

  // Se não mudou nada e não foi erro, marcar estagnação
  if (averageDelta === 0 && !reasons.includes('CONCEPT_MISS')) {
    reasons.push('TECHNICAL_STAGNATION')
  }

  // 7. Resumo legível da justificativa esportiva
  let reasonSummary = ''
  if (reasons.includes('CONCEPT_MISS')) {
    reasonSummary =
      'Regressão de projeto: o conceito aerodinâmico para a nova temporada não atingiu a correlação esperada no túnel de vento.'
  } else if (reasons.includes('TECHNICAL_BREAKTHROUGH')) {
    reasonSummary =
      'Salto técnico expressivo: o pacote do novo monoposto superou as metas de eficiência e pressão aerodinâmica.'
  } else if (reasons.includes('AGGRESSIVE_DEVELOPMENT')) {
    reasonSummary =
      'Aporte agressivo de P&D: investimento maciço gerou ganhos consistentes em integração e carga aerodinâmica.'
  } else if (reasons.includes('FINANCIAL_PRESSURE')) {
    reasonSummary =
      'Restrição orçamentária: com caixa comprometido, a equipe congelou programas discricionários e priorizou confiabilidade básica.'
  } else if (reasons.includes('RECOVERY_MODE')) {
    reasonSummary =
      'Plano de recuperação financeira: desenvolvimento contido para assegurar solvência operacional.'
  } else if (reasons.includes('TECHNICAL_STAGNATION')) {
    reasonSummary =
      'Estabilidade técnica: o carro manteve o patamar de desempenho sem ganhos expressivos em relação à concorrência.'
  } else {
    reasonSummary = 'Evolução regular de entressafra dentro do cronograma padrão de fábrica.'
  }

  // 8. Tentar debitar o custo econômico da carteira da IA se disponível
  let updatedWallet: AiTeamWallet | undefined = wallet
  let actualCostPaid = 0

  if (wallet && estimatedCostUsd > 0) {
    const auth = authorizeAndDebitAiExpense(
      wallet,
      {
        costUsd: estimatedCostUsd,
        priority: 'DEVELOPMENT',
        actionType: 'ANNUAL_CAR_DEVELOPMENT',
        description: `Desenvolvimento técnico anual do monoposto para a temporada ${seasonYear}`,
      },
      careerId,
      seasonYear,
    )
    if (auth.authorized) {
      updatedWallet = auth.newWallet
      actualCostPaid = auth.deductedCashUsd + auth.addedDebtUsd
    }
  }

  const snapshot: AiTeamAnnualDevSnapshot = {
    teamId: team.id,
    teamName: team.nome,
    seasonYear,
    beforeBaseline,
    afterBaseline: updatedBaseline,
    deltas,
    averageBefore: currentAvg,
    averageAfter: afterAvg,
    averageDelta,
    investmentLevel,
    investmentCostUsd: actualCostPaid || estimatedCostUsd,
    efficiency,
    financialStatus,
    finishPosition,
    reasons,
    reasonSummary,
    appliedAt: new Date().toISOString(),
  }

  return {
    snapshot,
    updatedBaseline,
    updatedWallet,
    hasChanges: anyChanged,
  }
}

/**
 * Interface do adaptador para desacoplamento e teste isolado
 */
export interface AiTeamAnnualDevAdapter {
  findReceiptByIdempotencyKey(key: string): Promise<any | null>
  createReceipt(receipt: {
    career_id: string
    user_id: string
    action_type: string
    idempotency_key: string
    payload: Record<string, unknown>
    status: 'EXECUTED' | 'REVERTED'
  }): Promise<any>
  updateCareerState(id: string, changes: Partial<CareerStateRecord>): Promise<CareerStateRecord>
  getCareerState?(id: string): Promise<CareerStateRecord | null>
}

/**
 * Orquestrador central de evolução anual de equipes IA
 * Executa uma única vez por temporada de forma idempotente.
 */
export async function processAnnualAiTeamsDevelopment(params: {
  career: CareerRecord
  seasonYear: number // ano que encerrou
  careerState: CareerStateRecord
  adapter: AiTeamAnnualDevAdapter
  constructorsStandings?: Array<{ teamId: string; points: number; position?: number }>
  eligibleTeamIds?: string[] // Se fornecido, filtra; se omitido, usa frozen configs
}): Promise<{
  alreadyProcessed: boolean
  processedCount: number
  snapshots: AiTeamAnnualDevSnapshot[]
  updatedCareerState?: CareerStateRecord
}> {
  const { career, seasonYear, careerState, adapter, constructorsStandings, eligibleTeamIds } =
    params
  const idempotencyKey = `AI_TEAM_ANNUAL_DEV_${career.id}_${seasonYear}`

  // 1. Verificação de idempotência no ledger de recibos canônicos
  const existingReceipt = await adapter.findReceiptByIdempotencyKey(idempotencyKey)
  if (existingReceipt) {
    return {
      alreadyProcessed: true,
      processedCount: 0,
      snapshots: [],
      updatedCareerState: careerState,
    }
  }

  // 2. Determinar equipes ativas na carreira
  const configs = career.teams_config_frozen || []
  const allTeamIds =
    eligibleTeamIds && eligibleTeamIds.length > 0 ? eligibleTeamIds : configs.map((c) => c.teamId)

  // 3. Regra de ouro: EQUIPE DO JOGADOR NÃO É ALTERADA
  const playerTeamId = career.managed_team_id
  const aiTeamIds = allTeamIds.filter((tId) => tId !== playerTeamId)

  // Mapear posição no campeonato anterior
  const standingsMap = new Map<string, number>()
  if (constructorsStandings && constructorsStandings.length > 0) {
    constructorsStandings.forEach((cs, idx) => {
      standingsMap.set(cs.teamId, cs.position || idx + 1)
    })
  }

  // Preparar ledger de trabalho
  const workingLedger: ContractsLedger = {
    ...(careerState.contracts_ledger || {}),
  } as ContractsLedger
  if (!(workingLedger as any).teamBaselinesOverride) {
    ;(workingLedger as any).teamBaselinesOverride = {}
  }
  if (!(workingLedger as any).aiTeamDevelopments) {
    ;(workingLedger as any).aiTeamDevelopments = {}
  }
  if (!workingLedger.aiWallets) {
    workingLedger.aiWallets = {}
  }

  const snapshots: AiTeamAnnualDevSnapshot[] = []
  let processedCount = 0

  for (const teamId of aiTeamIds) {
    const teamObj = teams.find((t) => t.id === teamId)
    if (!teamObj) continue

    const wallet = workingLedger.aiWallets[teamId]
    const finishPos = standingsMap.get(teamId)

    const result = computeAiTeamAnnualDevelopment({
      team: teamObj,
      careerId: career.id,
      seasonYear,
      careerState: { ...careerState, contracts_ledger: workingLedger },
      finishPosition: finishPos,
      wallet,
    })

    snapshots.push(result.snapshot)
    processedCount++

    // Persistir novo baseline
    ;(workingLedger as any).teamBaselinesOverride[teamId] = result.updatedBaseline

    // Persistir histórico de desenvolvimento
    if (!(workingLedger as any).aiTeamDevelopments[teamId]) {
      ;(workingLedger as any).aiTeamDevelopments[teamId] = []
    }
    ;(workingLedger as any).aiTeamDevelopments[teamId].push(result.snapshot)

    // Atualizar carteira
    if (result.updatedWallet) {
      workingLedger.aiWallets[teamId] = result.updatedWallet
    }
  }

  // 4. Salvar estado atualizado
  const updatedCareerState: CareerStateRecord = {
    ...careerState,
    contracts_ledger: workingLedger,
  }

  await adapter.updateCareerState(careerState.id, {
    contracts_ledger: workingLedger,
  })

  // 5. Criar recibo canônico imutável de idempotência
  await adapter.createReceipt({
    career_id: career.id,
    user_id: career.user_id,
    action_type: 'AI_TEAM_ANNUAL_DEV',
    idempotency_key: idempotencyKey,
    payload: {
      seasonYear,
      processedCount,
      appliedAt: new Date().toISOString(),
      summary: snapshots.map((s) => ({
        teamId: s.teamId,
        teamName: s.teamName,
        averageDelta: s.averageDelta,
        reasons: s.reasons,
      })),
    },
    status: 'EXECUTED',
  })

  return {
    alreadyProcessed: false,
    processedCount,
    snapshots,
    updatedCareerState,
  }
}

export const aiTeamAnnualDevService = {
  calculateCarBaselineAverage,
  getTeamCurrentCarBaseline,
  resolveTeamTier,
  computeAiTeamAnnualDevelopment,
  processAnnualAiTeamsDevelopment,
}
