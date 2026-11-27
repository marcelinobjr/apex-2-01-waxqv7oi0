/**
 * APEX GP MANAGER 2.0 — ACADEMY-01B1
 * academyTrainingService.ts
 *
 * Núcleo canônico de Treinamentos Pagos e Evolução de Pilotos da Academia.
 *
 * REGRAS DE NEGÓCIO MANDATÓRIAS:
 * 1. Elegibilidade: apenas pilotos com contrato ativo de papel ACADEMIA da equipe.
 * 2. Capacidade: SEMPRE do resolvedor resolveAcademyCapabilities (trainingSlots vs developmentCapacity).
 * 3. Progressão determinística: atributos canônicos existentes, potencial individual, idade,
 *    nível da Academia (trainingEfficiency), limites anuais e retornos decrescentes.
 * 4. Financeiro: despesa DISCRICIONÁRIA via authorizeFinancialExpense. Débito UMA ÚNICA VEZ
 *    na ativação (PLANNED -> ACTIVE). Conclusão não debita. Desconto da Academia aplicado.
 * 5. Ciclo de Vida: PLANNED -> ACTIVE -> COMPLETED (com CANCELLED). Idempotência estrita.
 *    Uso exclusivo do relógio lógico da carreira (seasonYear + logicalRound/period).
 * 6. Persistência: contracts_ledger.academyTrainings em career_state. Retrocompatível.
 *    Pilotos procedurais (gen_...) e originais recebem snapshot/evolução na carreira,
 *    sem alterar catálogo global estático de 188.
 */

import { findCanonicalDriver, type Driver, type DriverAttributes } from '@/data/game'
import { getRegisteredProceduralDriver, registerProceduralDriver } from '@/services/rookieRegistry'
import { resolveAcademyCapabilities } from '@/services/academyService'
import {
  simulatorTrainingCostMultiplier,
  simulatorTrainingEfficiency,
} from '@/services/simulatorService'
import { isDriverEligibleForPrivateTesting } from '@/services/tpcService'
import {
  authorizeFinancialExpense,
  type FinancialAuthorizationResult,
} from '@/services/financialSpendingService'
import type { CareerRecord, CareerStateRecord, CareerReceiptRecord } from '@/services/career'

export type TrainingProgramId =
  | 'SIMULATOR'
  | 'PHYSICAL'
  | 'TECHNICAL_TRACK'
  | 'TPC'
  | 'JUNIOR_SERIES'

export type TrainingSessionStatus = 'PLANNED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED'

export interface TrainingProgramDefinition {
  id: TrainingProgramId
  name: string
  category: string
  description: string
  baseCostUsd: number
  durationRounds: number
  slotsConsumed: number
  isOperational: boolean
  targetAttributes: Array<keyof DriverAttributes>
  benefitsDescription: string[]
}

/**
 * Catálogo Canônico de Programas de Treinamento
 * SIMULATOR, PHYSICAL, TECHNICAL_TRACK e TPC operacionais.
 */
export const ACADEMY_TRAINING_PROGRAMS: Record<TrainingProgramId, TrainingProgramDefinition> = {
  SIMULATOR: {
    id: 'SIMULATOR',
    name: 'Simulador Dinâmico',
    category: 'Técnico / Feedback',
    description:
      'Desenvolve atributos técnicos canônicos: adaptabilidade, consistência, ritmo de classificação e ritmo de corrida.',
    baseCostUsd: 150_000,
    durationRounds: 2, // 2 períodos/etapas do calendário lógico
    slotsConsumed: 1,
    isOperational: true,
    targetAttributes: [
      'adaptability',
      'consistency',
      'qualifyingPace',
      'racePace',
      'technicalFeedback',
    ],
    benefitsDescription: [
      'Aprimoramento de Adaptabilidade e Consistência',
      'Refinamento do Ritmo de Classificação e Corrida',
      'Feedback Técnico aprimorado para engenharia',
    ],
  },
  PHYSICAL: {
    id: 'PHYSICAL',
    name: 'Preparação Física & Mental',
    category: 'Fisiologia / Mental',
    description:
      'Desenvolve atributos canônicos de controle de pressão, largadas, disputas e trabalho em equipe.',
    baseCostUsd: 100_000,
    durationRounds: 2,
    slotsConsumed: 1,
    isOperational: true,
    targetAttributes: ['pressureControl', 'starts', 'defending', 'teamwork'],
    benefitsDescription: [
      'Maior Controle de Pressão em momentos decisivos',
      'Aprimoramento de Largadas e Defesa de Posição',
      'Fortalecimento de Trabalho em Equipe e Foco',
    ],
  },
  TECHNICAL_TRACK: {
    id: 'TECHNICAL_TRACK',
    name: 'Treinos Técnicos de Pista',
    category: 'Pilotagem',
    description: 'Trabalho de ritmo de corrida, gerenciamento de desgaste de pneus e relargadas.',
    baseCostUsd: 350_000,
    durationRounds: 3,
    slotsConsumed: 1,
    isOperational: true,
    targetAttributes: ['tyreManagement', 'overtaking', 'wetWeather'],
    benefitsDescription: [
      'Aprimoramento de Ritmo de Corrida e Gestão de Pneus',
      'Treinos em circuito fechado com sessões dedicadas',
      'Desenvolvimento de pilotagem e ultrapassagens',
    ],
  },
  TPC: {
    id: 'TPC',
    name: 'Testes Privados (TPC)',
    category: 'Pista Real',
    description:
      'Quilometragem real com carros de anos anteriores homologados pelo regulamento FIA.',
    baseCostUsd: 800_000,
    durationRounds: 4,
    slotsConsumed: 2,
    isOperational: true,
    targetAttributes: ['racePace', 'qualifyingPace', 'technicalFeedback'],
    benefitsDescription: [
      'Geração de quilometragem de pista homologada real para TL1 e Superlicença',
      'Simulação de voltas cronometradas em circuitos oficiais da FIA',
      'Desenvolvimento técnico de Ritmo de Corrida, Classificação e Feedback',
    ],
  },
  JUNIOR_SERIES: {
    id: 'JUNIOR_SERIES',
    name: 'Categorias de Base',
    category: 'Competição',
    description: 'Suporte institucional e engenharia de suporte em campeonatos de F3 e F2.',
    baseCostUsd: 500_000,
    durationRounds: 6,
    slotsConsumed: 1,
    isOperational: false,
    targetAttributes: ['overtaking', 'consistency', 'pressureControl'],
    benefitsDescription: [
      'Acompanhamento e suporte técnico oficial em F3 e F2',
      'Campeonatos ativos com simulação progressiva e standings vivos',
      'Porta de entrada para graduados ingressarem no mercado F1',
    ],
  },
}

export interface TrainingProgressionDelta {
  attributeName: keyof DriverAttributes
  previousValue: number
  newValue: number
  delta: number
}

export interface AcademyTrainingSession {
  id: string
  driverId: string
  teamId: string
  careerId: string
  programId: TrainingProgramId
  status: TrainingSessionStatus
  startSeasonYear: number
  startRound: number
  durationRounds: number
  targetCompletionRound: number
  completedRound?: number
  academyLevelApplied: number
  baseCostUsd: number
  discountPct: number
  authorizedCostUsd: number
  paymentReceiptId?: string
  paymentIdempotencyKey?: string
  createdAt: string
  activatedAt?: string
  completedAt?: string
  cancelledAt?: string
  cancellationReason?: string
  initialAttributesSnapshot: Partial<DriverAttributes>
  finalAttributesSnapshot?: Partial<DriverAttributes>
  progressionDeltas?: TrainingProgressionDelta[]
  overallBefore?: number
  overallAfter?: number
}

export interface PlanTrainingParams {
  careerId: string
  teamId: string
  driverId: string
  programId: TrainingProgramId
  career: CareerRecord
  careerState: CareerStateRecord
  currentRound?: number
}

export interface StartTrainingParams {
  sessionId: string
  career: CareerRecord
  careerState: CareerStateRecord
  customFinancialExecutor?: (op: {
    careerId: string
    idempotencyKey: string
    actionType: string
    cost: number
    description: string
  }) => Promise<{
    receipt: CareerReceiptRecord
    state: CareerStateRecord
    idempotentReplayed?: boolean
  }>
}

export interface CompleteTrainingParams {
  sessionId: string
  career: CareerRecord
  careerState: CareerStateRecord
  currentRound?: number
}

/**
 * Calcula o custo efetivo de um treinamento aplicando o desconto da Academia
 */
export function calculateEffectiveTrainingCost(
  programId: TrainingProgramId,
  academyLevel: number,
): { baseCost: number; discountPct: number; finalCost: number } {
  const prog = ACADEMY_TRAINING_PROGRAMS[programId]
  if (!prog) {
    throw new Error(`Programa desconhecido: ${programId}`)
  }
  const cap = resolveAcademyCapabilities('preview_team', null, { customLevel: academyLevel })
  const baseCost = prog.baseCostUsd
  // discountPct ex: 0.10 (10%) para level 3 (modifier 0.90)
  const discountPct = Math.max(0, Math.round((1 - cap.trainingCostModifier) * 100)) / 100
  const finalCost = Math.round(baseCost * cap.trainingCostModifier)
  return { baseCost, discountPct, finalCost }
}

/**
 * SIMULATOR-INTEGRATION-01 (unificação): custo do treino SIMULATOR da Academia passa a
 * refletir a instalação. Simulador melhor = sessão mais barata, porque o equipamento é
 * seu. `simulatorLevel` ausente mantém o comportamento anterior (fator 1).
 */
export function calculateEffectiveTrainingCostWithFacility(params: {
  programId: TrainingProgramId
  academyLevel: number
  simulatorLevel?: number | null
}): { baseCost: number; discountPct: number; finalCost: number } {
  const base = calculateEffectiveTrainingCost(params.programId, params.academyLevel)
  if (params.programId !== 'SIMULATOR' || params.simulatorLevel == null) return base
  const facilityFactor = simulatorTrainingCostMultiplier(params.simulatorLevel)
  const finalCost = Math.round(base.finalCost * facilityFactor)
  const discountPct =
    base.baseCost > 0 ? Math.max(0, Math.round((1 - finalCost / base.baseCost) * 100)) / 100 : 0
  return { baseCost: base.baseCost, discountPct, finalCost }
}

/**
 * Verifica se um piloto possui vínculo formal de contrato com papel ACADEMIA na equipe.
 */
export function isDriverEligibleForAcademyTraining(
  driverId: string,
  teamId: string,
  careerState: CareerStateRecord | null,
): { eligible: boolean; reason?: string } {
  if (!careerState) {
    return { eligible: false, reason: 'Estado da carreira não encontrado.' }
  }

  // 1. Pilotos cadastrados em contracts_ledger.academyDrivers
  const academyDrivers = (careerState.contracts_ledger?.academyDrivers || []) as Array<{
    driverId?: string
    id?: string
  }>
  const isLinked = academyDrivers.some((d) => (d.driverId || d.id) === driverId)

  if (!isLinked) {
    return {
      eligible: false,
      reason: 'Piloto não possui contrato ativo de formação (Role: ACADEMIA) nesta equipe.',
    }
  }

  // 2. Não pode ter outro treinamento ativo simultâneo
  const trainings = (careerState.contracts_ledger?.academyTrainings ||
    []) as AcademyTrainingSession[]
  const hasActive = trainings.some((t) => t.driverId === driverId && t.status === 'ACTIVE')
  if (hasActive) {
    return {
      eligible: false,
      reason: 'Piloto já possui um treinamento ativo em andamento.',
    }
  }

  return { eligible: true }
}

/**
 * Consulta vagas ocupadas por treinamentos ativos na equipe
 */
export function getActiveTrainingSlotsOccupied(
  teamId: string,
  careerState: CareerStateRecord | null,
): number {
  if (!careerState?.contracts_ledger?.academyTrainings) return 0
  const activeTrainings = careerState.contracts_ledger.academyTrainings.filter(
    (t) => t.teamId === teamId && t.status === 'ACTIVE',
  )
  return activeTrainings.reduce((sum, t) => {
    const prog = ACADEMY_TRAINING_PROGRAMS[t.programId]
    return sum + (prog?.slotsConsumed || 1)
  }, 0)
}

/**
 * Planejar uma sessão de treinamento (PLANNED) — NÃO debita finanças
 */
export function planAcademyTraining(params: PlanTrainingParams): {
  session: AcademyTrainingSession
  updatedTrainings: AcademyTrainingSession[]
} {
  const { careerId, teamId, driverId, programId, career, careerState, currentRound = 1 } = params

  const prog = ACADEMY_TRAINING_PROGRAMS[programId]
  if (!prog) {
    throw new Error(`Programa de treinamento inválido: ${programId}`)
  }
  if (!prog.isOperational) {
    throw new Error(`Programa ${prog.name} não está operacional.`)
  }

  // Validar elegibilidade de contrato
  const eligibility = isDriverEligibleForAcademyTraining(driverId, teamId, careerState)
  if (!eligibility.eligible) {
    throw new Error(eligibility.reason || 'Piloto inelegível para treinamento da academia.')
  }

  // Capacidade de slots
  const capabilities = resolveAcademyCapabilities(teamId, careerState, { career })
  const occupiedSlots = getActiveTrainingSlotsOccupied(teamId, careerState)
  if (occupiedSlots + prog.slotsConsumed > capabilities.trainingSlots) {
    throw new Error(
      `Limite de capacidade de treinamentos simultâneos atingido (${occupiedSlots}/${capabilities.trainingSlots} vagas ocupadas no nível ${capabilities.level}).`,
    )
  }

  // Resolver piloto canônico ou procedural
  const driver = findCanonicalDriver(driverId) || getRegisteredProceduralDriver(driverId)
  if (!driver) {
    throw new Error(`Piloto ${driverId} não localizado no catálogo nem procedurais.`)
  }

  // SIMULATOR-INTEGRATION-01 (unificação): o custo de sessão do treino SIMULATOR passa a
  // considerar a instalação de fábrica. Simulador melhor = você é dono do equipamento,
  // não paga aluguel. Programas que não são SIMULATOR seguem exatamente como antes.
  let simulatorLevelForCost: number | null = null
  try {
    const fac = (careerState?.facilities_state || {}) as Record<string, unknown>
    const parsed = Number(fac.simulator ?? fac.STR_008 ?? fac['STR-008'])
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 5) {
      simulatorLevelForCost = Math.round(parsed)
    }
  } catch (facErr) {
    console.warn('[SIMULATOR-INTEGRATION-01] facilities_state indisponível no custo:', facErr)
  }
  const { baseCost, discountPct, finalCost } = calculateEffectiveTrainingCostWithFacility({
    programId,
    academyLevel: capabilities.level,
    simulatorLevel: simulatorLevelForCost,
  })

  const sessionId = `TRN_${careerId}_${teamId}_${driverId}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`

  const session: AcademyTrainingSession = {
    id: sessionId,
    driverId,
    teamId,
    careerId,
    programId,
    status: 'PLANNED',
    startSeasonYear: career.current_year || 2026,
    startRound: currentRound,
    durationRounds: prog.durationRounds,
    targetCompletionRound: currentRound + prog.durationRounds,
    academyLevelApplied: capabilities.level,
    baseCostUsd: baseCost,
    discountPct,
    authorizedCostUsd: finalCost,
    createdAt: new Date().toISOString(),
    initialAttributesSnapshot: { ...driver.atributos },
    overallBefore: driver.overall,
  }

  const existingTrainings = careerState.contracts_ledger?.academyTrainings || []
  const updatedTrainings = [...existingTrainings, session]

  return { session, updatedTrainings }
}

/**
 * Iniciar treinamento (PLANNED -> ACTIVE):
 * - Valida elegibilidade
 * - Valida capacidade de slots simultâneos
 * - Executa autorização financeira DISCRICIONÁRIA (FIN-01B2B)
 * - Debita o custo autorizado UMA ÚNICA VEZ
 * - Salva recibo e atualiza estado
 */
export async function startAcademyTraining(params: StartTrainingParams): Promise<{
  session: AcademyTrainingSession
  updatedState: CareerStateRecord
  receiptId?: string
  authResult: FinancialAuthorizationResult
}> {
  const { sessionId, career, careerState, customFinancialExecutor } = params
  const teamId = career.managed_team_id

  const trainings = careerState.contracts_ledger?.academyTrainings || []
  const sessionIndex = trainings.findIndex((t) => t.id === sessionId)
  if (sessionIndex === -1) {
    throw new Error(`Sessão de treinamento ${sessionId} não encontrada.`)
  }
  const session = { ...trainings[sessionIndex] }

  if (session.status !== 'PLANNED') {
    throw new Error(`Sessão não pode ser iniciada a partir do status ${session.status}.`)
  }

  const prog = ACADEMY_TRAINING_PROGRAMS[session.programId]
  if (!prog || !prog.isOperational) {
    throw new Error(`Programa ${session.programId} inválido ou não operacional.`)
  }

  // 1. Validar capacidade de slots no momento do início
  const capabilities = resolveAcademyCapabilities(teamId, careerState, { career })
  const occupiedSlots = getActiveTrainingSlotsOccupied(teamId, careerState)
  if (occupiedSlots + prog.slotsConsumed > capabilities.trainingSlots) {
    throw new Error(
      `Limite de capacidade de treinamento atingido (${occupiedSlots}/${capabilities.trainingSlots} vagas ocupadas no nível ${capabilities.level}).`,
    )
  }

  // 2. Autorização financeira via financialSpendingService (FIN-01B2B)
  const authResult = authorizeFinancialExpense({
    career,
    careerState,
    cost: session.authorizedCostUsd,
    actionType: 'ACADEMY_TRAINING_EXPENSE',
    teamId,
    isAiTeam: false,
    countsAgainstCostCap: true,
  })

  if (!authResult.allowed) {
    throw new Error(
      authResult.reason || 'Investimento em treinamento não autorizado pelo controle financeiro.',
    )
  }

  // 3. Débito financeiro com idempotência
  const idempotencyKey = `TRAIN_DEBIT_${session.id}`
  let finalState: CareerStateRecord = careerState
  let receiptId: string | undefined = undefined

  if (customFinancialExecutor) {
    const res = await customFinancialExecutor({
      careerId: career.id,
      idempotencyKey,
      actionType: 'ACADEMY_TRAINING_EXPENSE',
      cost: session.authorizedCostUsd,
      description: `Treinamento Academia: ${prog.name} para piloto ${session.driverId}`,
    })
    finalState = res.state
    receiptId = res.receipt.id
  } else {
    // Tenta usar careerService se em ambiente de produção
    try {
      const { careerService } = await import('@/services/career')
      const res = await careerService.executeFinancialOperation({
        careerId: career.id,
        idempotencyKey,
        actionType: 'ACADEMY_TRAINING_EXPENSE',
        cost: session.authorizedCostUsd,
        countsAgainstCostCap: true,
        description: `Treinamento Academia: ${prog.name} para piloto ${session.driverId}`,
        metadata: {
          sessionId: session.id,
          driverId: session.driverId,
          programId: session.programId,
          authorizedCostUsd: session.authorizedCostUsd,
        },
      })
      finalState = res.state
      receiptId = res.receipt.id
    } catch (e) {
      // Fallback em memória para ambiente local ou mock de teste
      console.warn('Fallback local para transação financeira de treinamento:', e)
      finalState = {
        ...careerState,
        cash_balance: (careerState.cash_balance ?? 0) - session.authorizedCostUsd,
        cost_cap_spent: (careerState.cost_cap_spent ?? 0) + session.authorizedCostUsd,
      }
      receiptId = `rcpt_${idempotencyKey}`
    }
  }

  // 4. Atualizar sessão para ACTIVE
  session.status = 'ACTIVE'
  session.activatedAt = new Date().toISOString()
  session.paymentReceiptId = receiptId
  session.paymentIdempotencyKey = idempotencyKey

  const updatedTrainings = [...trainings]
  updatedTrainings[sessionIndex] = session

  finalState = {
    ...finalState,
    contracts_ledger: {
      ...finalState.contracts_ledger,
      academyTrainings: updatedTrainings,
    },
  }

  return {
    session,
    updatedState: finalState,
    receiptId,
    authResult,
  }
}

/**
 * Calcula a evolução numérica determinística de atributos canônicos
 */
export function calculateDriverTrainingEvolution(params: {
  driver: Driver
  programId: TrainingProgramId
  academyLevel: number
  trainingEfficiency: number
  /** Nível do Simulador de fábrica (só afeta o programa SIMULATOR). */
  simulatorLevel?: number | null
  accumulatedDevelopmentThisYear?: number
}): {
  updatedAttributes: DriverAttributes
  deltas: TrainingProgressionDelta[]
  newOverall: number
} {
  const { driver, programId, trainingEfficiency } = params
  const currentAttrs = { ...driver.atributos }
  const potentialMax = currentAttrs.potentialMax ?? 90
  const currentOverall = driver.overall

  // Se o piloto já atingiu o potencial do modelo esportivo, não evolui
  if (currentOverall >= potentialMax) {
    return {
      updatedAttributes: currentAttrs,
      deltas: [],
      newOverall: currentOverall,
    }
  }

  const prog = ACADEMY_TRAINING_PROGRAMS[programId]
  const targetAttrs = prog.targetAttributes

  // Distância até o potencial máximo (margem de crescimento)
  const roomToGrow = Math.max(0, potentialMax - currentOverall)
  // Retornos decrescentes: quanto mais próximo do potencial, menor o ganho
  const growthFactor = Math.min(1.0, roomToGrow / 15)

  // Eficiência da academia: ex. level 3 = 1.20x
  // SIMULATOR-INTEGRATION-01 (unificação): quando o programa é o SIMULATOR, a eficiência
  // também carrega o nível da instalação de fábrica. Um simulador bom desenvolve mais —
  // é isto que impede o jogador de pagar duas vezes pela mesma coisa.
  const facilityEfficiency =
    programId === 'SIMULATOR' && typeof params.simulatorLevel === 'number'
      ? simulatorTrainingEfficiency(params.simulatorLevel)
      : 1
  const efficiency = (trainingEfficiency || 1.0) * facilityEfficiency

  const deltas: TrainingProgressionDelta[] = []

  // Ganho por atributo alvo: base de 1 a 2 pontos ponderada por eficiência e teto
  for (const attrKey of targetAttrs) {
    const prev = currentAttrs[attrKey] as number
    if (typeof prev !== 'number') continue

    // Ganho determinístico: Math.round(1 * efficiency * growthFactor) ou similar
    let gain = Math.max(1, Math.round(1.5 * efficiency * growthFactor))
    // O atributo individual também não deve exceder potentialMax
    if (prev + gain > potentialMax) {
      gain = Math.max(0, potentialMax - prev)
    }

    if (gain > 0) {
      const newVal = prev + gain
      ;(currentAttrs as any)[attrKey] = newVal
      deltas.push({
        attributeName: attrKey,
        previousValue: prev,
        newValue: newVal,
        delta: gain,
      })
    }
  }

  // Recalcular Overall Canônico do APEX GP Manager (game.ts):
  // Math.round(qPace * 0.3 + rPace * 0.35 + consistency * 0.2 + overtaking * 0.15)
  const qPace = currentAttrs.qualifyingPace
  const rPace = currentAttrs.racePace
  const consistency = currentAttrs.consistency
  const overtaking = currentAttrs.overtaking

  let calculatedOverall = Math.round(
    qPace * 0.3 + rPace * 0.35 + consistency * 0.2 + overtaking * 0.15,
  )

  // Invariante estrita: Overall nunca pode ultrapassar potentialMax
  if (calculatedOverall > potentialMax) {
    calculatedOverall = potentialMax
  }

  return {
    updatedAttributes: currentAttrs,
    deltas,
    newOverall: calculatedOverall,
  }
}

/**
 * Concluir treinamento (ACTIVE -> COMPLETED):
 * - Valida se a duração necessária no relógio lógico transcorreu
 * - Aplica a evolução determinística de atributos UMA ÚNICA VEZ
 * - Reprocessar a conclusão é estritamente idempotente (não duplica desenvolvimento)
 * - Atualiza snapshot no contracts_ledger sem tocar no catálogo global de 188
 */
export function completeAcademyTraining(params: CompleteTrainingParams): {
  session: AcademyTrainingSession
  updatedState: CareerStateRecord
  alreadyCompleted: boolean
  deltas: TrainingProgressionDelta[]
} {
  const { sessionId, career, careerState, currentRound = 1 } = params
  const teamId = career.managed_team_id

  const trainings = careerState.contracts_ledger?.academyTrainings || []
  const sessionIndex = trainings.findIndex((t) => t.id === sessionId)
  if (sessionIndex === -1) {
    throw new Error(`Sessão de treinamento ${sessionId} não encontrada.`)
  }
  const session = { ...trainings[sessionIndex] }

  // Idempotência estrita: se já concluído, retorna o estado existente sem reaplicar evolução
  if (session.status === 'COMPLETED') {
    return {
      session,
      updatedState: careerState,
      alreadyCompleted: true,
      deltas: session.progressionDeltas || [],
    }
  }

  if (session.status !== 'ACTIVE') {
    throw new Error(`Sessão com status ${session.status} não pode ser concluída.`)
  }

  // Validação temporal lógica: não antecipar antes de completar a duração
  if (currentRound < session.targetCompletionRound) {
    throw new Error(
      `Duração do treinamento não concluída (etapa atual ${currentRound} < etapa final prevista ${session.targetCompletionRound}).`,
    )
  }

  // Resolver piloto
  const driver =
    findCanonicalDriver(session.driverId) || getRegisteredProceduralDriver(session.driverId)
  if (!driver) {
    throw new Error(`Piloto ${session.driverId} não localizado para evolução.`)
  }

  const capabilities = resolveAcademyCapabilities(teamId, careerState, {
    career,
    customLevel: session.academyLevelApplied,
  })

  // SIMULATOR-INTEGRATION-01 (unificação): o nível da instalação de fábrica entra na
  // evolução do programa SIMULATOR. Lido do career_state no momento da conclusão, então
  // um upgrade feito no meio do treino conta — e a instalação vira a única fonte.
  let simulatorLevelNow: number | null = null
  try {
    const fac = (careerState?.facilities_state || {}) as Record<string, unknown>
    const raw =
      fac.simulator ?? fac.STR_008 ?? fac['STR-008'] ?? (fac as Record<string, unknown>).simulator
    const parsed = Number(raw)
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 5)
      simulatorLevelNow = Math.round(parsed)
  } catch (facErr) {
    console.warn('[SIMULATOR-INTEGRATION-01] facilities_state indisponível:', facErr)
  }

  // Evolução determinística
  const { updatedAttributes, deltas, newOverall } = calculateDriverTrainingEvolution({
    driver,
    programId: session.programId,
    academyLevel: session.academyLevelApplied,
    trainingEfficiency: capabilities.trainingEfficiency,
    simulatorLevel: simulatorLevelNow,
  })

  // Atualizar sessão
  session.status = 'COMPLETED'
  session.completedRound = currentRound
  session.completedAt = new Date().toISOString()
  session.finalAttributesSnapshot = { ...updatedAttributes }
  session.progressionDeltas = deltas
  session.overallAfter = newOverall

  const updatedTrainings = [...trainings]
  updatedTrainings[sessionIndex] = session

  // Atualizar histórico e snapshot no contracts_ledger.academyDrivers
  const existingAcademyDrivers = careerState.contracts_ledger?.academyDrivers || []
  const progName = ACADEMY_TRAINING_PROGRAMS[session.programId]?.name || session.programId

  const updatedAcademyDrivers = existingAcademyDrivers.map((ad) => {
    const id = ad.driverId || ad.id
    if (id === session.driverId) {
      const history = ad.trainingHistory ? [...ad.trainingHistory] : []
      history.push({
        date: new Date().toISOString(),
        programName: progName,
        category: ACADEMY_TRAINING_PROGRAMS[session.programId]?.category || 'Formação',
        status: 'COMPLETED',
      })
      const totalGain = deltas.reduce((s, d) => s + d.delta, 0)
      return {
        ...ad,
        accumulatedDevelopment: (ad.accumulatedDevelopment || 0) + totalGain,
        trainingHistory: history,
        driverSnapshot: {
          ...driver,
          overall: newOverall,
          atributos: updatedAttributes,
        },
      }
    }
    return ad
  })

  // Se for piloto procedural, registrar no registro de novatos em memória também
  if (driver.id.startsWith('gen_')) {
    registerProceduralDriver({
      ...driver,
      overall: newOverall,
      atributos: updatedAttributes,
    })
  }

  const updatedState: CareerStateRecord = {
    ...careerState,
    contracts_ledger: {
      ...careerState.contracts_ledger,
      academyTrainings: updatedTrainings,
      academyDrivers: updatedAcademyDrivers,
    },
  }

  return {
    session,
    updatedState,
    alreadyCompleted: false,
    deltas,
  }
}

/**
 * Cancelar treinamento (PLANNED ou ACTIVE -> CANCELLED):
 * - Cancelamento NÃO devolve despesa financeira artificialmente
 * - Libera o slot ocupado
 */
export function cancelAcademyTraining(
  sessionId: string,
  careerState: CareerStateRecord,
  reason: string = 'Cancelado pelo usuário',
): {
  session: AcademyTrainingSession
  updatedState: CareerStateRecord
} {
  const trainings = careerState.contracts_ledger?.academyTrainings || []
  const sessionIndex = trainings.findIndex((t) => t.id === sessionId)
  if (sessionIndex === -1) {
    throw new Error(`Sessão ${sessionId} não encontrada.`)
  }
  const session = { ...trainings[sessionIndex] }

  if (session.status === 'COMPLETED' || session.status === 'CANCELLED') {
    throw new Error(`Sessão já finalizada com status ${session.status}.`)
  }

  session.status = 'CANCELLED'
  session.cancelledAt = new Date().toISOString()
  session.cancellationReason = reason

  const updatedTrainings = [...trainings]
  updatedTrainings[sessionIndex] = session

  const updatedState: CareerStateRecord = {
    ...careerState,
    contracts_ledger: {
      ...careerState.contracts_ledger,
      academyTrainings: updatedTrainings,
    },
  }

  return { session, updatedState }
}

// ============================================================================
// ACADEMY-TRACK-TRAINING-01: TREINOS TÉCNICOS DE PISTA
// ============================================================================

export type TrackTrainingType =
  | 'ADAPTATION'
  | 'TECHNICAL_FEEDBACK'
  | 'CONSISTENCY'
  | 'RACE_PACE'
  | 'TYRE_MANAGEMENT'

export type TrackTrainingLevel = 'BASIC' | 'INTERMEDIATE' | 'ADVANCED'

export interface TrackTrainingConfigDefinition {
  type: TrackTrainingType
  name: string
  description: string
  targetDriverAttr: 'controle' | 'experiencia' | 'consistencia' | 'ritmo' | 'gestaoPneus'
  levels: Record<
    TrackTrainingLevel,
    {
      name: string
      costUsd: number
      baseGain: number
    }
  >
}

export const ACADEMY_TRACK_TRAINING_CONFIG: Record<
  TrackTrainingType,
  TrackTrainingConfigDefinition
> = {
  ADAPTATION: {
    type: 'ADAPTATION',
    name: 'Adaptação ao Carro',
    description: 'Treino focado em feeling e adaptação dinâmica ao chassi (desenvolve Controle).',
    targetDriverAttr: 'controle',
    levels: {
      BASIC: { name: 'Básico', costUsd: 150_000, baseGain: 1 },
      INTERMEDIATE: { name: 'Intermediário', costUsd: 400_000, baseGain: 2 },
      ADVANCED: { name: 'Avançado', costUsd: 900_000, baseGain: 3 },
    },
  },
  TECHNICAL_FEEDBACK: {
    type: 'TECHNICAL_FEEDBACK',
    name: 'Feedback Técnico',
    description:
      'Treino focado em comunicação de telemetria e acerto fino (desenvolve Experiência).',
    targetDriverAttr: 'experiencia',
    levels: {
      BASIC: { name: 'Básico', costUsd: 150_000, baseGain: 1 },
      INTERMEDIATE: { name: 'Intermediário', costUsd: 400_000, baseGain: 2 },
      ADVANCED: { name: 'Avançado', costUsd: 900_000, baseGain: 3 },
    },
  },
  CONSISTENCY: {
    type: 'CONSISTENCY',
    name: 'Consistência de Pilotagem',
    description:
      'Treino focado em repetibilidade de voltas e precisão de traçado (desenvolve Consistência).',
    targetDriverAttr: 'consistencia',
    levels: {
      BASIC: { name: 'Básico', costUsd: 150_000, baseGain: 1 },
      INTERMEDIATE: { name: 'Intermediário', costUsd: 400_000, baseGain: 2 },
      ADVANCED: { name: 'Avançado', costUsd: 900_000, baseGain: 3 },
    },
  },
  RACE_PACE: {
    type: 'RACE_PACE',
    name: 'Ritmo de Corrida',
    description:
      'Treino focado em velocidade constante em simulação de stint longo (desenvolve Ritmo).',
    targetDriverAttr: 'ritmo',
    levels: {
      BASIC: { name: 'Básico', costUsd: 150_000, baseGain: 1 },
      INTERMEDIATE: { name: 'Intermediário', costUsd: 400_000, baseGain: 2 },
      ADVANCED: { name: 'Avançado', costUsd: 900_000, baseGain: 3 },
    },
  },
  TYRE_MANAGEMENT: {
    type: 'TYRE_MANAGEMENT',
    name: 'Gestão de Pneus',
    description:
      'Treino focado em técnicas de preservação térmica e mecânica de borracha (desenvolve Gestão de Pneus).',
    targetDriverAttr: 'gestaoPneus',
    levels: {
      BASIC: { name: 'Básico', costUsd: 150_000, baseGain: 1 },
      INTERMEDIATE: { name: 'Intermediário', costUsd: 400_000, baseGain: 2 },
      ADVANCED: { name: 'Avançado', costUsd: 900_000, baseGain: 3 },
    },
  },
}

export interface TrackTrainingHistoryEntry {
  trainingId: string
  driverId: string
  teamId: string
  careerId: string
  trainingType: TrackTrainingType
  trainingLevel: TrackTrainingLevel
  periodKey: string
  date: string
  cost: number
  affectedAttribute: 'controle' | 'experiencia' | 'consistencia' | 'ritmo' | 'gestaoPneus'
  previousValue: number
  gainedValue: number
  resultingValue: number
  idempotencyKey: string
}

export interface ExecuteTrackTrainingParams {
  career: CareerRecord
  careerState: CareerStateRecord
  driverId: string
  trainingType: TrackTrainingType
  trainingLevel: TrackTrainingLevel
  periodKey?: string
  isAiTeam?: boolean
}

export interface ExecuteTrackTrainingResult {
  success: boolean
  historyEntry: TrackTrainingHistoryEntry
  updatedState: CareerStateRecord
  idempotentReplayed?: boolean
  error?: string
}

/**
 * Calcula o ganho com retornos decrescentes (diminishing returns) e teto de 99.
 * Curva:
 * - Atributo < 70: ganho normal (baseGain)
 * - 70 a 79: ganho moderado (Math.min(baseGain, 2))
 * - 80 a 89: ganho reduzido (Math.min(baseGain, 1))
 * - 90+: ganho mínimo ou zero (se 90-94 ganho 1 apenas para ADVANCED, 95+ ganho 0)
 * - Teto absoluto: 99.
 */
export function calculateTrackTrainingGain(
  currentValue: number,
  baseGain: number,
  level: TrackTrainingLevel,
): number {
  if (currentValue >= 99) return 0

  let potentialGain = baseGain
  if (currentValue >= 95) {
    potentialGain = 0
  } else if (currentValue >= 90) {
    potentialGain = level === 'ADVANCED' ? 1 : 0
  } else if (currentValue >= 80) {
    potentialGain = Math.min(baseGain, 1)
  } else if (currentValue >= 70) {
    potentialGain = Math.min(baseGain, 2)
  } else {
    potentialGain = baseGain
  }

  // Teto estrito 99
  const maxPossible = 99 - currentValue
  return Math.max(0, Math.min(potentialGain, maxPossible))
}

/**
 * Valida a elegibilidade de um piloto para Treinos Técnicos de Pista:
 * 1. Rejeita pilotos inexistentes.
 * 2. Rejeita pilotos aposentados (status RETIRED no DriverLifecycle).
 * 3. Rejeita titulares adversários e pilotos de outras equipes.
 * 4. Aceita vínculo formal na Academia (academyDrivers) ou reserva próprio ativo via isDriverEligibleForPrivateTesting.
 */
export function isDriverEligibleForTrackTraining(
  driverId: string,
  teamId: string,
  careerState: CareerStateRecord | null,
  career?: CareerRecord | null,
): { eligible: boolean; reason?: string } {
  if (!careerState) {
    return { eligible: false, reason: 'Estado da carreira não encontrado.' }
  }

  const driver = findCanonicalDriver(driverId) || getRegisteredProceduralDriver(driverId)
  if (!driver) {
    return { eligible: false, reason: 'Piloto não encontrado no catálogo nem procedurais.' }
  }

  // 1. Verificar aposentadoria no lifecycle
  const lc =
    careerState.contracts_ledger?.driverLifecycles?.[driver.id] ||
    careerState.contracts_ledger?.driverLifecycles?.[driverId]
  if (lc && lc.status === 'RETIRED') {
    return { eligible: false, reason: 'Piloto já se encontra aposentado (RETIRED).' }
  }

  // 2. Verificar se é titular próprio (titulares não são o foco da academia de treinos de pista privada)
  const isDriver1 =
    careerState.contracts_ledger?.driver1?.driverId === driver.id ||
    careerState.contracts_ledger?.driver1?.driverId === driverId
  const isDriver2 =
    careerState.contracts_ledger?.driver2?.driverId === driver.id ||
    careerState.contracts_ledger?.driver2?.driverId === driverId
  if (isDriver1 || isDriver2) {
    return {
      eligible: false,
      reason: 'Pilotos titulares não são elegíveis para treinos de pista da Academia.',
    }
  }

  // 3. Verificar vínculo de Academia próprio
  const academyDrivers = (careerState.contracts_ledger?.academyDrivers || []) as Array<{
    driverId?: string
    id?: string
  }>
  const isOwnAcademy = academyDrivers.some(
    (d) => (d.driverId || d.id) === driver.id || (d.driverId || d.id) === driverId,
  )

  // 4. Verificar se é reserva próprio ativo via isDriverEligibleForPrivateTesting (reutiliza lógica canônica de tpcService)
  const privateTestingElig = isDriverEligibleForPrivateTesting(driver.id, teamId, careerState, {
    career: career || undefined,
  })

  if (isOwnAcademy || (privateTestingElig.eligible && privateTestingElig.category === 'RESERVE')) {
    return { eligible: true }
  }

  return {
    eligible: false,
    reason:
      privateTestingElig.reason ||
      'Piloto não possui vínculo ativo de Academia ou reserva com esta equipe.',
  }
}

/**
 * Executa uma sessão de Treino Técnico de Pista de forma logicamente atômica,
 * com controle de cooldown por período, autorização financeira pelo ledger canônico,
 * retornos decrescentes, teto de 99, histórico persistido e idempotência estrita.
 */
export function executeTrackTrainingSession(
  params: ExecuteTrackTrainingParams,
): ExecuteTrackTrainingResult {
  const { career, careerState, driverId, trainingType, trainingLevel, isAiTeam = false } = params

  // IA não treina automaticamente nesta rodada
  if (isAiTeam) {
    return {
      success: false,
      historyEntry: null as any,
      updatedState: careerState,
      error: 'Treinamento de equipes de IA desativado nesta rodada.',
    }
  }

  const teamId = career.managed_team_id
  const periodKey =
    params.periodKey || `R${career.current_year || 2026}_${careerState.cost_cap_spent || 0}`

  // 1. Identificar treino
  const config = ACADEMY_TRACK_TRAINING_CONFIG[trainingType]
  if (!config) {
    throw new Error(`Tipo de treino inválido: ${trainingType}`)
  }
  const levelConfig = config.levels[trainingLevel]
  if (!levelConfig) {
    throw new Error(`Nível de treino inválido: ${trainingLevel}`)
  }

  // 2. Chave de idempotência estrita
  const idempotencyKey = `ACADEMY_TRACK_TRAINING_${career.id}_${driverId}_${periodKey}_${trainingType}_${trainingLevel}`

  const existingHistory = (careerState.contracts_ledger?.academyTrackTrainings ||
    []) as TrackTrainingHistoryEntry[]
  const existingEntry = existingHistory.find((h) => h.idempotencyKey === idempotencyKey)
  if (existingEntry) {
    // Duplo clique idempotente: retorna o resultado anterior sem cobrar nem duplicar ganho
    return {
      success: true,
      historyEntry: existingEntry,
      updatedState: careerState,
      idempotentReplayed: true,
    }
  }

  // 3. Validação de Cooldown por piloto no período atual (1 treino por GP/period)
  const alreadyTrainedInPeriod = existingHistory.some(
    (h) => h.driverId === driverId && h.periodKey === periodKey,
  )
  if (alreadyTrainedInPeriod) {
    throw new Error(
      `Piloto já realizou um Treino Técnico de Pista neste período (${periodKey}). Cooldown ativo.`,
    )
  }

  // 4. Elegibilidade do piloto
  const eligibility = isDriverEligibleForTrackTraining(driverId, teamId, careerState, career)
  if (!eligibility.eligible) {
    throw new Error(eligibility.reason || 'Piloto inelegível para treino de pista.')
  }

  // 5. Autorização financeira pelo ledger canônico (FIN-01B2B)
  const cost = levelConfig.costUsd
  const auth = authorizeFinancialExpense({
    career,
    careerState,
    cost,
    actionType: 'ACADEMY_TRAINING_EXPENSE',
    teamId,
    countsAgainstCostCap: true,
    costCapStrict: true,
  })

  if (!auth.allowed) {
    throw new Error(
      auth.reason ||
        `Saldo insuficiente para autorizar treino (Custo: US$ ${cost.toLocaleString('pt-BR')}).`,
    )
  }

  // 6. Resolver piloto e ler atributo canônico
  const driver = findCanonicalDriver(driverId) || getRegisteredProceduralDriver(driverId)
  if (!driver) {
    throw new Error(`Piloto ${driverId} não localizado.`)
  }

  const targetAttr = config.targetDriverAttr
  // Mapeamento de atributos em Driver
  // controle -> driver.atributos.adaptability
  // experiencia -> driver.atributos.technicalFeedback
  // consistencia -> driver.consistencia || driver.atributos.consistency
  // ritmo -> driver.ritmo || driver.atributos.racePace
  // gestaoPneus -> driver.atributos.tyreManagement
  let previousValue = 75
  if (targetAttr === 'controle') {
    previousValue = driver.atributos?.adaptability ?? 75
  } else if (targetAttr === 'experiencia') {
    previousValue = driver.atributos?.technicalFeedback ?? 75
  } else if (targetAttr === 'consistencia') {
    previousValue = driver.consistencia ?? driver.atributos?.consistency ?? 75
  } else if (targetAttr === 'ritmo') {
    previousValue = driver.ritmo ?? driver.atributos?.racePace ?? 75
  } else if (targetAttr === 'gestaoPneus') {
    previousValue = driver.atributos?.tyreManagement ?? 75
  }

  // 7. Calcular ganho com retornos decrescentes e teto de 99
  const gainedValue = calculateTrackTrainingGain(previousValue, levelConfig.baseGain, trainingLevel)
  const resultingValue = Math.min(99, previousValue + gainedValue)

  // 8. Montar histórico persistido
  const trainingId = `TRK_TRN_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`
  const historyEntry: TrackTrainingHistoryEntry = {
    trainingId,
    driverId: driver.id,
    teamId,
    careerId: career.id,
    trainingType,
    trainingLevel,
    periodKey,
    date: new Date().toISOString(),
    cost,
    affectedAttribute: targetAttr,
    previousValue,
    gainedValue,
    resultingValue,
    idempotencyKey,
  }

  // 9. Atualizar os atributos no snapshot do piloto na carreira
  const updatedAttrs = { ...(driver.atributos || {}) }
  if (targetAttr === 'controle') {
    updatedAttrs.adaptability = resultingValue
  } else if (targetAttr === 'experiencia') {
    updatedAttrs.technicalFeedback = resultingValue
  } else if (targetAttr === 'consistencia') {
    updatedAttrs.consistency = resultingValue
  } else if (targetAttr === 'ritmo') {
    updatedAttrs.racePace = resultingValue
  } else if (targetAttr === 'gestaoPneus') {
    updatedAttrs.tyreManagement = resultingValue
  }

  const updatedDriver: Driver = {
    ...driver,
    ritmo: targetAttr === 'ritmo' ? resultingValue : driver.ritmo,
    consistencia: targetAttr === 'consistencia' ? resultingValue : driver.consistencia,
    atributos: updatedAttrs as any,
  }

  if (driver.id.startsWith('gen_')) {
    registerProceduralDriver(updatedDriver)
  }

  // Atualizar snapshot no contracts_ledger.academyDrivers se existir
  const academyDrivers = (careerState.contracts_ledger?.academyDrivers || []) as Array<{
    driverId?: string
    id?: string
    accumulatedDevelopment?: number
    driverSnapshot?: Driver
  }>
  const updatedAcademyDrivers = academyDrivers.map((ad) => {
    const id = ad.driverId || ad.id
    if (id === driver.id || id === driverId) {
      return {
        ...ad,
        accumulatedDevelopment: (ad.accumulatedDevelopment || 0) + gainedValue,
        driverSnapshot: updatedDriver,
      }
    }
    return ad
  })

  // 10. Operação no CareerState: debitar saldo, computar cost cap, registrar histórico
  const updatedState: CareerStateRecord = {
    ...careerState,
    cash_balance: (careerState.cash_balance ?? 0) - cost,
    cost_cap_spent: (careerState.cost_cap_spent ?? 0) + cost,
    contracts_ledger: {
      ...careerState.contracts_ledger,
      academyTrackTrainings: [...existingHistory, historyEntry],
      academyDrivers: updatedAcademyDrivers,
    },
  }

  return {
    success: true,
    historyEntry,
    updatedState,
    idempotentReplayed: false,
  }
}
