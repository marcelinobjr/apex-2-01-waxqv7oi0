/**
 * APEX GP MANAGER 2.0 — ACADEMY-01B2A (BLOCO A)
 * tpcService.ts
 *
 * Motor Canônico de Simulação e Homologação de TPC (Testing of Previous Cars)
 *
 * REQUISITOS REGULAMENTARES & ARQUITETURAIS:
 * 1. Fluxo:
 *    - Selecionar piloto vinculado à Academia (papel ACADEMIA ativo, até 22 anos).
 *    - NÃO exigir Superlicença para iniciar TPC (objetivo é acumular os primeiros 300 / 1.200 km).
 *    - Custo e vagas: reutiliza resolvedor de capacidades (resolveAcademyCapabilities)
 *      e catálogo ACADEMY_TRAINING_PROGRAMS['TPC'].
 *    - Autorização financeira discricionária via authorizeFinancialExpense (FIN-01B2B)
 *      com débito ÚNICO no início (PLANNED -> ACTIVE). Cancelamento não devolve fundos.
 * 2. Simulação de Sessão Privada Determinística:
 *    - Executa voltas cronometradas realistas com base no tempo de volta de referência do circuito,
 *      atributos de ritmo/consistência do piloto e clima/condições de teste privado.
 *    - Circuitos e extensões OBRIGATORIAMENTE do catálogo canônico (circuit.extensaoKm, nunca hardcoded).
 *    - km = voltas_completadas × extensão_da_volta.
 *    - Interrupções parciais (ex: falha mecânica do carro de teste antigo, bandeira vermelha privada)
 *      computam estritamente apenas as voltas completas até a interrupção.
 * 3. Homologação & Persistência:
 *    - Registra evento de quilometragem homologada via recordHomologatedMileageEvent (ACADEMY-01C1)
 *      com activityType: 'TPC_TEST' e idempotencyKey canônica: `TPC_HOMOLOGATION_${sessionId}`.
 *    - Atualiza registro canônico de Superlicença caso atinja os critérios (300 km -> TL1).
 *    - Persiste sessão completa em contracts_ledger.tpcSessions (ou academyTrainings com metadados TPC).
 *    - Evolução esportiva determinística: aprimora atributos canônicos com retornos decrescentes
 *      sem alterar automaticamente o overall (experiência homologada vs ganho técnico).
 *    - NÃO adiciona km aos componentes do carro atual da equipe (não há desgaste no carro de corrida vigente).
 * 4. Idempotência Estrita:
 *    - Repetir a conclusão não duplica km, dinheiro, voltas nem evolução.
 */

import {
  circuits,
  findCanonicalDriver,
  type Circuit,
  type Driver,
  type DriverAttributes,
} from '@/data/game'
import { getRegisteredProceduralDriver, registerProceduralDriver } from '@/services/rookieRegistry'
import { resolveAcademyCapabilities } from '@/services/academyService'
import {
  ACADEMY_TRAINING_PROGRAMS,
  getActiveTrainingSlotsOccupied,
  calculateEffectiveTrainingCost,
  isDriverEligibleForAcademyTraining,
  type AcademyTrainingSession,
  type TrainingProgressionDelta,
} from '@/services/academyTrainingService'
import type { DriverContractRecord } from '@/services/driverMarketService'
import {
  recordHomologatedMileageEvent,
  grantProvisionalFpAuthorization,
  getTotalHomologatedMileageKm,
  evaluateDriverSuperlicenceEligibility,
  SUPERLICENCE_REGULATORY_CONFIG,
  type HomologatedMileageEvent,
} from '@/services/superlicenceService'
import {
  authorizeFinancialExpense,
  type FinancialAuthorizationResult,
} from '@/services/financialSpendingService'
import type { CareerRecord, CareerStateRecord, CareerReceiptRecord } from '@/services/career'

export type TpcSessionStatus = 'PLANNED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED'

export interface TpcLapResult {
  lapNumber: number
  lapTimeS: number
  isCompleted: boolean
  sector1S?: number
  sector2S?: number
  sector3S?: number
}

export interface TpcSimulationResult {
  circuitId: string
  circuitName: string
  circuitLapKm: number
  scheduledLaps: number
  completedLaps: number
  totalKm: number
  bestLapTimeS: number
  averageLapTimeS: number
  laps: TpcLapResult[]
  interruptionReason?: string
  wasInterrupted: boolean
}

export interface TpcSessionRecord {
  id: string
  careerId: string
  teamId: string
  driverId: string
  driverName: string
  seasonYear: number
  circuitId: string
  circuitName: string
  circuitLapKm: number
  scheduledLaps: number
  completedLaps: number
  totalKm: number
  status: TpcSessionStatus
  startRound: number
  targetCompletionRound: number
  completedRound?: number
  academyLevelApplied: number
  baseCostUsd: number
  discountPct: number
  authorizedCostUsd: number
  paymentReceiptId?: string
  paymentIdempotencyKey?: string
  homologationIdempotencyKey: string
  isHomologated: boolean
  homologatedMileageEventId?: string
  createdAt: string
  activatedAt?: string
  completedAt?: string
  cancelledAt?: string
  cancellationReason?: string
  interruptionReason?: string
  initialAttributesSnapshot: Partial<DriverAttributes>
  finalAttributesSnapshot?: Partial<DriverAttributes>
  progressionDeltas?: TrainingProgressionDelta[]
  overallBefore?: number
  overallAfter?: number
  lapsSummary?: {
    bestLapTimeS: number
    averageLapTimeS: number
  }
}

export interface PlanTpcSessionParams {
  careerId: string
  teamId: string
  driverId: string
  circuitId: string
  scheduledLaps?: number
  career: CareerRecord
  careerState: CareerStateRecord
  currentRound?: number
  contracts?: DriverContractRecord[]
}
export interface StartTpcSessionParams {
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

export interface CompleteTpcSessionParams {
  sessionId: string
  career: CareerRecord
  careerState: CareerStateRecord
  currentRound?: number
  simulationOverride?: {
    forcedCompletedLaps?: number
    interruptionReason?: string
  }
}

/**
 * Cria gerador pseudo-aleatório determinístico baseado em semente de texto
 */
function createDeterministicRng(seed: string): () => number {
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  let s = h >>> 0
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0
    return s / 4294967296
  }
}

/**
 * Simula determinística e realisticamente uma sessão privada de TPC
 * km = voltas_completadas × extensão_da_volta (do catálogo).
 * Voltas não completadas ou interrupções NÃO recebem quilometragem.
 */
export function simulateTpcSessionExecution(params: {
  driver: Driver
  circuit: Circuit
  scheduledLaps: number
  seed: string
  forceInterruptionAtLap?: number
  interruptionReason?: string
}): TpcSimulationResult {
  const { driver, circuit, scheduledLaps, seed, forceInterruptionAtLap, interruptionReason } =
    params

  const circuitLapKm = circuit.extensaoKm
  if (!circuitLapKm || circuitLapKm <= 0) {
    throw new Error(`Circuito ${circuit.nome} possui extensão inválida no catálogo canônico.`)
  }

  const rng = createDeterministicRng(seed)
  const baseLapTime = circuit.tempoVoltaRefS || 80.0

  // Ponderação de ritmo e consistência do piloto
  const rPace = driver.atributos?.racePace ?? driver.ritmo ?? 70
  const consistency = driver.atributos?.consistency ?? driver.consistencia ?? 70
  const paceDelta = (80 - rPace) * 0.05 // cada ponto abaixo de 80 adiciona ~0.05s
  const consistencyVariance = Math.max(0.1, (100 - consistency) * 0.015) // piloto inconsistente varia mais

  const laps: TpcLapResult[] = []
  let bestLapTimeS = Infinity
  let sumFlyingTime = 0
  let completedCount = 0
  let wasInterrupted = false
  let effectiveInterruptionReason: string | undefined = undefined

  // Chance natural rara de interrupção se não forçada (ex: 2% por stint se rng < 0.02)
  const naturalInterruptionThreshold = 0.003

  for (let l = 1; l <= scheduledLaps; l++) {
    // Verificar interrupção forçada por teste ou simulação
    if (forceInterruptionAtLap !== undefined && l > forceInterruptionAtLap) {
      wasInterrupted = true
      effectiveInterruptionReason =
        interruptionReason || `Interrupção técnica de testes na volta ${forceInterruptionAtLap}.`
      break
    }

    // Verificar interrupção natural determinística
    if (forceInterruptionAtLap === undefined && l > 10 && rng() < naturalInterruptionThreshold) {
      wasInterrupted = true
      effectiveInterruptionReason =
        'Interrupção mecânica preventiva no sistema de arrefecimento do carro anterior.'
      break
    }

    // Variação de tempo da volta
    const variance = (rng() - 0.5) * consistencyVariance
    const lapTime = Math.round((baseLapTime + paceDelta + variance) * 1000) / 1000

    // Setores determinísticos
    const s1 = Math.round((lapTime * 0.32 + (rng() - 0.5) * 0.08) * 1000) / 1000
    const s2 = Math.round((lapTime * 0.38 + (rng() - 0.5) * 0.08) * 1000) / 1000
    const s3 = Math.round((lapTime - s1 - s2) * 1000) / 1000

    laps.push({
      lapNumber: l,
      lapTimeS: lapTime,
      isCompleted: true,
      sector1S: s1,
      sector2S: s2,
      sector3S: s3,
    })

    if (lapTime < bestLapTimeS) {
      bestLapTimeS = lapTime
    }
    sumFlyingTime += lapTime
    completedCount++
  }

  const averageLapTimeS =
    completedCount > 0 ? Math.round((sumFlyingTime / completedCount) * 1000) / 1000 : 0
  const finalBestLap = completedCount > 0 ? bestLapTimeS : 0

  // Quilometragem oficial estrita: voltas efetivamente completadas × extensão canônica da volta
  const totalKm = Math.round(completedCount * circuitLapKm * 10) / 10

  return {
    circuitId: circuit.id,
    circuitName: circuit.nome,
    circuitLapKm,
    scheduledLaps,
    completedLaps: completedCount,
    totalKm,
    bestLapTimeS: finalBestLap,
    averageLapTimeS,
    laps,
    interruptionReason: effectiveInterruptionReason,
    wasInterrupted,
  }
}

/**
 * Consulta sessões TPC registradas no estado da carreira
 */
export function getTpcSessions(careerState: CareerStateRecord | null): TpcSessionRecord[] {
  if (!careerState?.contracts_ledger) return []
  const raw = (careerState.contracts_ledger as any).tpcSessions
  if (!Array.isArray(raw)) return []
  return raw as TpcSessionRecord[]
}

/**
 * Verifica elegibilidade específica para o programa TPC:
 * - Contrato ativo com papel ACADEMIA na equipe;
 * - Idade até 22 anos inclusive (sem limite inferior para pilotar em testes privados);
 * - NÃO exige Superlicença prévia (objetivo do TPC é acumular os primeiros 300 / 1.200 km);
 * - Não possuir outra sessão de treinamento ativa simultânea.
 */
export interface PrivateTestingEligibilityOptions {
  career?: CareerRecord | null
  contracts?: DriverContractRecord[] | null
  referenceDate?: string
  seasonYear?: number
}

/**
 * TPC-RESERVE-01: Elegibilidade canônica para Testes Privados TPC (Testing of Previous Cars).
 * Aceita exclusivamente duas categorias:
 * A. Academia: piloto com vínculo ativo de Academia da própria equipe (regra atual, inalterada).
 * B. Reserva: piloto com contrato ATIVO da própria equipe contendo role = RESERVE.
 * Rejeita: reservas de outra equipe, contratos expirados, agentes livres, titulares, pilotos de outra carreira.
 */
export function isDriverEligibleForPrivateTesting(
  driverId: string,
  teamId: string,
  careerState: CareerStateRecord | null,
  optionsOrRefDate?: string | PrivateTestingEligibilityOptions,
  extraOptions?: PrivateTestingEligibilityOptions,
): { eligible: boolean; category?: 'ACADEMY' | 'RESERVE'; reason?: string } {
  if (!careerState) {
    return { eligible: false, reason: 'Estado da carreira não encontrado.' }
  }

  const options: PrivateTestingEligibilityOptions =
    typeof optionsOrRefDate === 'string'
      ? { referenceDate: optionsOrRefDate, ...extraOptions }
      : optionsOrRefDate || {}

  const canon = findCanonicalDriver(driverId) || getRegisteredProceduralDriver(driverId)
  if (!canon) {
    return { eligible: false, reason: 'Registro do piloto não localizado.' }
  }
  const canonId = canon.id

  // 1. Piloto não pode possuir outra sessão de treinamento ativa simultânea
  const trainings = (careerState.contracts_ledger?.academyTrainings ||
    []) as AcademyTrainingSession[]
  const hasActiveTraining = trainings.some(
    (t) => (t.driverId === driverId || t.driverId === canonId) && t.status === 'ACTIVE',
  )
  if (hasActiveTraining) {
    return {
      eligible: false,
      reason: 'Piloto já possui um treinamento ou teste ativo em andamento.',
    }
  }

  const seasonYear =
    options.seasonYear || options.career?.current_year || (careerState as any).current_year || 2026

  const evalDate = options.referenceDate || `${seasonYear}-06-01`

  // 2. Categoria A: Piloto com vínculo ativo de formação na Academia da própria equipe
  const academyDrivers = (careerState.contracts_ledger?.academyDrivers || []) as Array<{
    driverId?: string
    id?: string
  }>
  const isLinkedToAcademy = academyDrivers.some(
    (d) => (d.driverId || d.id) === driverId || (d.driverId || d.id) === canonId,
  )

  if (isLinkedToAcademy) {
    const evalResult = evaluateDriverSuperlicenceEligibility({
      driverId: canonId,
      career: options.career || null,
      careerState,
      referenceDate: evalDate,
    })

    if (
      evalResult.age !== null &&
      evalResult.age > SUPERLICENCE_REGULATORY_CONFIG.academyMaxAgeInclusive
    ) {
      return {
        eligible: false,
        reason: `Piloto com ${evalResult.age} anos excede a idade limite de formação da Academia (${SUPERLICENCE_REGULATORY_CONFIG.academyMaxAgeInclusive} anos).`,
      }
    }

    return { eligible: true, category: 'ACADEMY' }
  }

  // 3. Categoria B: Piloto com contrato ATIVO de piloto reserva da própria equipe (Role = RESERVE)
  // Requisitos estritos: carreira correta, equipe correta, contrato ativo, período/temporada compatível, role = RESERVE.
  const targetCareerId = options.career?.id || careerState.career_id

  if (options.contracts && options.contracts.length > 0) {
    // Validar contra a lista canônica de contratos
    const driverContracts = options.contracts.filter((c) => {
      const cId = c.driver_id
      return (
        cId === driverId ||
        cId === canonId ||
        (cId.startsWith('pil_') && cId.replace('pil_', 'driver_') === canonId) ||
        (cId.startsWith('driver_') && cId.replace('driver_', 'pil_') === canonId)
      )
    })

    if (driverContracts.length === 0) {
      return {
        eligible: false,
        reason: 'Piloto sem vínculo contratual ativo com a equipe (agente livre).',
      }
    }

    // Verificar se pertence a outra carreira
    if (targetCareerId) {
      const hasOtherCareer = driverContracts.some(
        (c) => c.career_id && c.career_id !== targetCareerId,
      )
      const hasThisCareer = driverContracts.some(
        (c) => !c.career_id || c.career_id === targetCareerId,
      )
      if (hasOtherCareer && !hasThisCareer) {
        return {
          eligible: false,
          reason: 'Contrato do piloto pertence a outra carreira.',
        }
      }
    }

    // Verificar se piloto está aposentado (RETIRED) no lifecycle
    const lifecycles = careerState.contracts_ledger?.driverLifecycles
    const lc = lifecycles?.[canonId] || lifecycles?.[driverId]
    if (lc?.status === 'RETIRED') {
      return {
        eligible: false,
        reason:
          'Piloto já se encontra aposentado (RETIRED) e não pode realizar testes privados TPC.',
      }
    }

    // Filtrar contratos da carreira alvo
    const careerContracts = driverContracts.filter(
      (c) => !targetCareerId || !c.career_id || c.career_id === targetCareerId,
    )

    // Verificar se possui contrato ativo com outra equipe
    const activeOtherTeam = careerContracts.find(
      (c) => c.team_id !== teamId && c.contract_status === 'ACTIVE',
    )
    const hasThisTeamContract = careerContracts.some((c) => c.team_id === teamId)
    if (activeOtherTeam && !hasThisTeamContract) {
      return {
        eligible: false,
        reason: 'Piloto possui contrato ativo de piloto reserva com outra equipe.',
      }
    }

    const thisTeamContracts = careerContracts.filter((c) => c.team_id === teamId)
    if (thisTeamContracts.length === 0) {
      return {
        eligible: false,
        reason: 'Piloto não possui vínculo contratual com esta equipe.',
      }
    }

    // Titulares não podem realizar TPC
    const isTitular = thisTeamContracts.some(
      (c) => (c.role === 'PRIMARY_1' || c.role === 'PRIMARY_2') && c.contract_status === 'ACTIVE',
    )
    if (isTitular) {
      return {
        eligible: false,
        reason:
          'Pilotos titulares não são elegíveis para testes privados TPC (exclusivo para Academia ou Reserva).',
      }
    }

    // Verificar role RESERVE
    const reserveContract = thisTeamContracts.find((c) => c.role === 'RESERVE')
    if (!reserveContract) {
      return {
        eligible: false,
        reason: 'Piloto não possui contrato de piloto reserva (Role: RESERVE) nesta equipe.',
      }
    }

    if (reserveContract.contract_status === 'EXPIRED') {
      return {
        eligible: false,
        reason: 'Contrato de piloto reserva está expirado.',
      }
    }

    if (reserveContract.contract_status !== 'ACTIVE') {
      return {
        eligible: false,
        reason: `Contrato de piloto reserva não está ativo (status: ${reserveContract.contract_status}).`,
      }
    }

    if (seasonYear < reserveContract.start_season || seasonYear > reserveContract.end_season) {
      return {
        eligible: false,
        reason: `Contrato de piloto reserva incompatível com a temporada atual (${seasonYear}). Vigência: ${reserveContract.start_season}-${reserveContract.end_season}.`,
      }
    }

    return { eligible: true, category: 'RESERVE' }
  }

  // Fallback para contracts_ledger da equipe gerenciada quando lista de contratos não for fornecida explicitamente
  const ledger = careerState.contracts_ledger
  if (ledger) {
    const lifecycles = ledger.driverLifecycles
    const lc = lifecycles?.[canonId] || lifecycles?.[driverId]
    if (lc?.status === 'RETIRED') {
      return {
        eligible: false,
        reason:
          'Piloto já se encontra aposentado (RETIRED) e não pode realizar testes privados TPC.',
      }
    }
    // Titulares do ledger não são elegíveis para TPC
    const d1Id = ledger.driver1?.driverId
    const d2Id = ledger.driver2?.driverId
    const isTitular =
      (d1Id && (d1Id === driverId || d1Id === canonId)) ||
      (d2Id && (d2Id === driverId || d2Id === canonId))

    if (isTitular) {
      return {
        eligible: false,
        reason:
          'Pilotos titulares não são elegíveis para testes privados TPC (exclusivo para Academia ou Reserva).',
      }
    }

    const resId = ledger.reserveDriver?.driverId
    const isReserveInLedger =
      resId &&
      (resId === driverId ||
        resId === canonId ||
        (resId.startsWith('pil_') && resId.replace('pil_', 'driver_') === canonId) ||
        (resId.startsWith('driver_') && resId.replace('driver_', 'pil_') === canonId))

    if (isReserveInLedger && ledger.reserveDriver) {
      if (options.career && options.career.managed_team_id !== teamId) {
        return {
          eligible: false,
          reason: 'Piloto reserva pertence a outra equipe.',
        }
      }
      return { eligible: true, category: 'RESERVE' }
    }
  }

  return {
    eligible: false,
    reason:
      'Piloto não possui contrato ativo de formação (Role: ACADEMIA) ou reserva (Role: RESERVE) nesta equipe.',
  }
}

/**
 * Reexporta/mantém compatibilidade direta com a assinatura de isDriverEligibleForTpc.
 */
export function isDriverEligibleForTpc(
  driverId: string,
  teamId: string,
  careerState: CareerStateRecord | null,
  optionsOrRefDate?: string | PrivateTestingEligibilityOptions,
  extraOptions?: PrivateTestingEligibilityOptions,
): { eligible: boolean; category?: 'ACADEMY' | 'RESERVE'; reason?: string } {
  return isDriverEligibleForPrivateTesting(
    driverId,
    teamId,
    careerState,
    optionsOrRefDate,
    extraOptions,
  )
}

/**
 * Planejar uma sessão TPC (PLANNED) — NÃO debita finanças e NÃO homologa km
 */
export function planTpcSession(params: PlanTpcSessionParams): {
  session: TpcSessionRecord
  updatedState: CareerStateRecord
} {
  const {
    careerId,
    teamId,
    driverId,
    circuitId,
    scheduledLaps = 80,
    career,
    careerState,
    currentRound = 1,
  } = params

  // 1. Validar elegibilidade
  const eligibility = isDriverEligibleForPrivateTesting(driverId, teamId, careerState, {
    career,
    contracts: params.contracts,
    referenceDate: `${career.current_year || 2026}-06-01`,
    seasonYear: career.current_year || 2026,
  })
  if (!eligibility.eligible) {
    throw new Error(eligibility.reason || 'Piloto inelegível para programa TPC.')
  }

  // 2. Validar circuito canônico
  const circuit = circuits.find((c) => c.id === circuitId)
  if (!circuit) {
    throw new Error(`Circuito ${circuitId} não encontrado no catálogo canônico.`)
  }

  // 3. Capacidade de vagas (slotsConsumed = 2 para TPC)
  const progTpc = ACADEMY_TRAINING_PROGRAMS.TPC
  const capabilities = resolveAcademyCapabilities(teamId, careerState, { career })
  const occupiedSlots = getActiveTrainingSlotsOccupied(teamId, careerState)
  if (occupiedSlots + progTpc.slotsConsumed > capabilities.trainingSlots) {
    throw new Error(
      `Vagas simultâneas insuficientes na Academia: TPC requer ${progTpc.slotsConsumed} vagas (${occupiedSlots}/${capabilities.trainingSlots} ocupadas no nível ${capabilities.level}).`,
    )
  }

  // 4. Custos e descontos
  const { baseCost, discountPct, finalCost } = calculateEffectiveTrainingCost(
    'TPC',
    capabilities.level,
  )

  const driver = findCanonicalDriver(driverId) || getRegisteredProceduralDriver(driverId)
  if (!driver) {
    throw new Error(`Piloto ${driverId} não localizado.`)
  }

  const sessionId = `TPC_${careerId}_${teamId}_${driverId}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`
  const homologationIdempotencyKey = `TPC_HOMOLOGATION_${sessionId}`

  const session: TpcSessionRecord = {
    id: sessionId,
    careerId,
    teamId,
    driverId,
    driverName: driver.nome,
    seasonYear: career.current_year || 2026,
    circuitId: circuit.id,
    circuitName: circuit.nome,
    circuitLapKm: circuit.extensaoKm,
    scheduledLaps,
    completedLaps: 0,
    totalKm: 0,
    status: 'PLANNED',
    startRound: currentRound,
    targetCompletionRound: currentRound + progTpc.durationRounds,
    academyLevelApplied: capabilities.level,
    baseCostUsd: baseCost,
    discountPct,
    authorizedCostUsd: finalCost,
    homologationIdempotencyKey,
    isHomologated: false,
    createdAt: new Date().toISOString(),
    initialAttributesSnapshot: { ...driver.atributos },
    overallBefore: driver.overall,
  }

  // Salvar tanto em contracts_ledger.tpcSessions quanto no array de academyTrainings
  const existingTpc = getTpcSessions(careerState)
  const updatedTpc = [...existingTpc, session]

  // Espelho em academyTrainings para interoperabilidade do motor de capacidade
  const trainingMirror: AcademyTrainingSession = {
    id: session.id,
    driverId: session.driverId,
    teamId: session.teamId,
    careerId: session.careerId,
    programId: 'TPC',
    status: 'PLANNED',
    startSeasonYear: session.seasonYear,
    startRound: session.startRound,
    durationRounds: progTpc.durationRounds,
    targetCompletionRound: session.targetCompletionRound,
    academyLevelApplied: session.academyLevelApplied,
    baseCostUsd: session.baseCostUsd,
    discountPct: session.discountPct,
    authorizedCostUsd: session.authorizedCostUsd,
    createdAt: session.createdAt,
    initialAttributesSnapshot: { ...session.initialAttributesSnapshot },
    overallBefore: session.overallBefore,
  }

  const existingTrainings = careerState.contracts_ledger?.academyTrainings || []
  const updatedTrainings = [...existingTrainings, trainingMirror]

  const updatedState: CareerStateRecord = {
    ...careerState,
    contracts_ledger: {
      ...careerState.contracts_ledger,
      tpcSessions: updatedTpc as any,
      academyTrainings: updatedTrainings,
    },
  }

  return { session, updatedState }
}

/**
 * Iniciar sessão TPC (PLANNED -> ACTIVE):
 * - Valida autorização financeira discricionária (FIN-01B2B)
 * - Débito UMA ÚNICA VEZ na ativação
 * - Aloca vagas simultâneas
 * - NÃO homologa km ainda (a simulação ocorre na execução/conclusão)
 */
export async function startTpcSession(params: StartTpcSessionParams): Promise<{
  session: TpcSessionRecord
  updatedState: CareerStateRecord
  receiptId?: string
  authResult: FinancialAuthorizationResult
}> {
  const { sessionId, career, careerState, customFinancialExecutor } = params
  const teamId = career.managed_team_id

  const tpcList = getTpcSessions(careerState)
  const sessionIndex = tpcList.findIndex((s) => s.id === sessionId)
  if (sessionIndex === -1) {
    throw new Error(`Sessão de TPC ${sessionId} não encontrada.`)
  }
  const session = { ...tpcList[sessionIndex] }

  if (session.status !== 'PLANNED') {
    throw new Error(`Sessão não pode ser iniciada a partir do status ${session.status}.`)
  }

  const progTpc = ACADEMY_TRAINING_PROGRAMS.TPC

  // 1. Validar capacidade de vagas no momento de ativação
  const capabilities = resolveAcademyCapabilities(teamId, careerState, { career })
  const occupiedSlots = getActiveTrainingSlotsOccupied(teamId, careerState)
  if (occupiedSlots + progTpc.slotsConsumed > capabilities.trainingSlots) {
    throw new Error(
      `Limite de vagas de treino atingido (${occupiedSlots}/${capabilities.trainingSlots} vagas ocupadas no nível ${capabilities.level}).`,
    )
  }

  // 2. Autorização financeira via financialSpendingService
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
      authResult.reason ||
        'Investimento no programa TPC não autorizado pelo controle financeiro (saldo insuficiente ou dívidas prioritárias).',
    )
  }

  // 3. Débito financeiro com chave de idempotência dedicada
  const paymentIdempotencyKey = `TPC_DEBIT_${session.id}`
  let finalState: CareerStateRecord = careerState
  let receiptId: string | undefined = undefined

  if (customFinancialExecutor) {
    const res = await customFinancialExecutor({
      careerId: career.id,
      idempotencyKey: paymentIdempotencyKey,
      actionType: 'ACADEMY_TRAINING_EXPENSE',
      cost: session.authorizedCostUsd,
      description: `Programa TPC Academia: ${session.circuitName} para piloto ${session.driverName}`,
    })
    finalState = res.state
    receiptId = res.receipt.id
  } else {
    try {
      const { careerService } = await import('@/services/career')
      const res = await careerService.executeFinancialOperation({
        careerId: career.id,
        idempotencyKey: paymentIdempotencyKey,
        actionType: 'ACADEMY_TRAINING_EXPENSE',
        cost: session.authorizedCostUsd,
        countsAgainstCostCap: true,
        description: `Programa TPC Academia: ${session.circuitName} para piloto ${session.driverName}`,
        metadata: {
          sessionId: session.id,
          driverId: session.driverId,
          circuitId: session.circuitId,
          authorizedCostUsd: session.authorizedCostUsd,
        },
      })
      finalState = res.state
      receiptId = res.receipt.id
    } catch (e) {
      console.warn('Fallback local para transação financeira do TPC:', e)
      finalState = {
        ...careerState,
        cash_balance: (careerState.cash_balance ?? 0) - session.authorizedCostUsd,
        cost_cap_spent: (careerState.cost_cap_spent ?? 0) + session.authorizedCostUsd,
      }
      receiptId = `rcpt_${paymentIdempotencyKey}`
    }
  }

  // 4. Atualizar status da sessão para ACTIVE
  session.status = 'ACTIVE'
  session.activatedAt = new Date().toISOString()
  session.paymentReceiptId = receiptId
  session.paymentIdempotencyKey = paymentIdempotencyKey

  const updatedTpc = [...tpcList]
  updatedTpc[sessionIndex] = session

  // Atualizar espelho em academyTrainings
  const existingTrainings = finalState.contracts_ledger?.academyTrainings || []
  const trainingIndex = existingTrainings.findIndex((t) => t.id === session.id)
  let updatedTrainings = [...existingTrainings]
  if (trainingIndex >= 0) {
    updatedTrainings[trainingIndex] = {
      ...updatedTrainings[trainingIndex],
      status: 'ACTIVE',
      activatedAt: session.activatedAt,
      paymentReceiptId: receiptId,
      paymentIdempotencyKey,
    }
  }

  finalState = {
    ...finalState,
    contracts_ledger: {
      ...finalState.contracts_ledger,
      tpcSessions: updatedTpc as any,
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
 * Concluir sessão TPC (ACTIVE -> COMPLETED):
 * - Simula execução determinística das voltas no circuito;
 * - km = voltas_efetivamente_completadas × circuit.extensaoKm;
 * - Homologa quilometragem no registro canônico ACADEMY-01C1 (recordHomologatedMileageEvent);
 * - Atualiza Dossiê FIA / autorizações provisórias (TL1 se atingiu 300 km);
 * - Desenvolve atributos esportivos canônicos (reutilizando política da 01B1);
 * - Idempotência estrita: se já concluído, não duplica km, cobranças nem evolução.
 * - NÃO afeta desgaste dos carros atuais da equipe.
 */
export function completeTpcSession(params: CompleteTpcSessionParams): {
  session: TpcSessionRecord
  updatedState: CareerStateRecord
  simulationResult: TpcSimulationResult
  homologatedEvent: HomologatedMileageEvent
  provisionalFpGranted: boolean
  alreadyCompleted: boolean
  deltas: TrainingProgressionDelta[]
} {
  const { sessionId, career, careerState, currentRound = 1, simulationOverride } = params
  const teamId = career.managed_team_id

  const tpcList = getTpcSessions(careerState)
  const sessionIndex = tpcList.findIndex((s) => s.id === sessionId)
  if (sessionIndex === -1) {
    throw new Error(`Sessão de TPC ${sessionId} não encontrada.`)
  }
  const session = { ...tpcList[sessionIndex] }

  // 1. Idempotência estrita: se já concluída, retorna sem reaplicar km nem evolução
  if (session.status === 'COMPLETED') {
    const existingMileage = (careerState.contracts_ledger as any)?.homologatedMileageLedger || []
    const matchEvent = existingMileage.find(
      (e: HomologatedMileageEvent) => e.idempotencyKey === session.homologationIdempotencyKey,
    )

    return {
      session,
      updatedState: careerState,
      simulationResult: {
        circuitId: session.circuitId,
        circuitName: session.circuitName,
        circuitLapKm: session.circuitLapKm,
        scheduledLaps: session.scheduledLaps,
        completedLaps: session.completedLaps,
        totalKm: session.totalKm,
        bestLapTimeS: session.lapsSummary?.bestLapTimeS || 0,
        averageLapTimeS: session.lapsSummary?.averageLapTimeS || 0,
        laps: [],
        interruptionReason: session.interruptionReason,
        wasInterrupted: !!session.interruptionReason,
      },
      homologatedEvent: matchEvent || ({ completedKm: session.totalKm } as any),
      provisionalFpGranted: false,
      alreadyCompleted: true,
      deltas: session.progressionDeltas || [],
    }
  }

  if (session.status !== 'ACTIVE') {
    throw new Error(`Sessão com status ${session.status} não pode ser concluída.`)
  }

  // 2. Validação do relógio lógico
  if (currentRound < session.targetCompletionRound) {
    throw new Error(
      `Duração da sessão TPC não concluída (etapa atual ${currentRound} < término previsto ${session.targetCompletionRound}).`,
    )
  }

  // 3. Resolver piloto e circuito
  const driver =
    findCanonicalDriver(session.driverId) || getRegisteredProceduralDriver(session.driverId)
  if (!driver) {
    throw new Error(`Piloto ${session.driverId} não localizado para execução do TPC.`)
  }

  const circuit = circuits.find((c) => c.id === session.circuitId)
  if (!circuit) {
    throw new Error(`Circuito ${session.circuitId} não localizado no catálogo canônico.`)
  }

  // 4. Executar Simulação Determinística da Sessão Privada
  const simSeed = `${career.master_seed || 'APEX'}_TPC_${session.id}_${session.driverId}_${circuit.id}`
  const simulationResult = simulateTpcSessionExecution({
    driver,
    circuit,
    scheduledLaps: session.scheduledLaps,
    seed: simSeed,
    forceInterruptionAtLap: simulationOverride?.forcedCompletedLaps,
    interruptionReason: simulationOverride?.interruptionReason,
  })

  // 5. Homologação canônica da quilometragem efetivamente realizada
  // km = voltas completadas × extensão da volta (sem arredondamento fictício)
  const completedKm = simulationResult.totalKm

  let workingState = careerState
  let homologatedEvent: HomologatedMileageEvent

  if (completedKm > 0) {
    const factor = SUPERLICENCE_REGULATORY_CONFIG.tpcMileageConversionFactor ?? 1.0
    const convertedKm = Math.round(completedKm * factor * 10) / 10
    const recordResult = recordHomologatedMileageEvent({
      careerId: career.id,
      careerState: workingState,
      driverId: session.driverId,
      responsibleTeamId: teamId,
      seasonYear: session.seasonYear,
      eventDate: `${session.seasonYear}-06-15`,
      activityType: 'TPC_TEST',
      completedKm: convertedKm,
      evidenceSource: `Sessão Homologada TPC: ${circuit.nome} (${simulationResult.completedLaps} voltas, fator ${(factor * 100).toFixed(0)}%)`,
      idempotencyKey: session.homologationIdempotencyKey,
    })
    workingState = recordResult.updatedState
    homologatedEvent = recordResult.event
  } else {
    // 0 voltas (sessão sem voltas válidas não gera km)
    homologatedEvent = {
      id: `KM_ZERO_${session.id}`,
      idempotencyKey: session.homologationIdempotencyKey,
      driverId: session.driverId,
      careerId: career.id,
      responsibleTeamId: teamId,
      seasonYear: session.seasonYear,
      eventDate: `${session.seasonYear}-06-15`,
      activityType: 'TPC_TEST',
      completedKm: 0,
      isHomologated: false,
      evidenceSource: 'Sessão sem voltas válidas completadas',
      recordedAt: new Date().toISOString(),
    }
  }

  // 6. Atualização automática do Dossiê FIA se atingiu requisitos de TL1 (17 anos + 300 km)
  let provisionalFpGranted = false
  const evalPostTpc = evaluateDriverSuperlicenceEligibility({
    driverId: session.driverId,
    career,
    careerState: workingState,
    referenceDate: `${session.seasonYear}-06-15`,
  })

  if (evalPostTpc.canObtainFpAuthorization) {
    const grantRes = grantProvisionalFpAuthorization({
      driverId: session.driverId,
      career,
      careerState: workingState,
      referenceDate: `${session.seasonYear}-06-15`,
    })
    if (grantRes.granted) {
      workingState = grantRes.updatedState
      provisionalFpGranted = true
    }
  }

  // 7. Formação Esportiva / Ganho Técnico (sem inflar overall indiscriminadamente)
  const capabilities = resolveAcademyCapabilities(teamId, workingState, {
    career,
    customLevel: session.academyLevelApplied,
  })

  // Evolução esportiva determinística
  const currentAttrs = { ...driver.atributos }
  const potentialMax = currentAttrs.potentialMax ?? 90
  const currentOverall = driver.overall
  const roomToGrow = Math.max(0, potentialMax - currentOverall)
  const growthFactor = Math.min(1.0, roomToGrow / 15)
  const efficiency = capabilities.trainingEfficiency || 1.0

  const deltas: TrainingProgressionDelta[] = []
  const targetAttrs = ACADEMY_TRAINING_PROGRAMS.TPC.targetAttributes

  if (currentOverall < potentialMax && simulationResult.completedLaps >= 20) {
    for (const attrKey of targetAttrs) {
      const prev = currentAttrs[attrKey] as number
      if (typeof prev !== 'number') continue

      // TPC desenvolve ritmo e feedback com base na quilometragem percorrida
      let gain = Math.max(1, Math.round(1.5 * efficiency * growthFactor))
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
  }

  // Recalcular overall canônico
  const qPace = currentAttrs.qualifyingPace
  const rPace = currentAttrs.racePace
  const consistency = currentAttrs.consistency
  const overtaking = currentAttrs.overtaking
  let newOverall = Math.round(qPace * 0.3 + rPace * 0.35 + consistency * 0.2 + overtaking * 0.15)
  if (newOverall > potentialMax) {
    newOverall = potentialMax
  }

  // 8. Atualizar registro da sessão TPC
  session.status = 'COMPLETED'
  session.completedRound = currentRound
  session.completedAt = new Date().toISOString()
  session.completedLaps = simulationResult.completedLaps
  session.totalKm = simulationResult.totalKm
  session.interruptionReason = simulationResult.interruptionReason
  session.isHomologated = simulationResult.totalKm > 0
  session.homologatedMileageEventId = homologatedEvent.id
  session.finalAttributesSnapshot = { ...currentAttrs }
  session.progressionDeltas = deltas
  session.overallAfter = newOverall
  session.lapsSummary = {
    bestLapTimeS: simulationResult.bestLapTimeS,
    averageLapTimeS: simulationResult.averageLapTimeS,
  }

  const updatedTpcList = [...tpcList]
  updatedTpcList[sessionIndex] = session

  // Atualizar espelho em academyTrainings
  const existingTrainings = workingState.contracts_ledger?.academyTrainings || []
  const trainingIndex = existingTrainings.findIndex((t) => t.id === session.id)
  let updatedTrainings = [...existingTrainings]
  if (trainingIndex >= 0) {
    updatedTrainings[trainingIndex] = {
      ...updatedTrainings[trainingIndex],
      status: 'COMPLETED',
      completedRound: currentRound,
      completedAt: session.completedAt,
      finalAttributesSnapshot: { ...currentAttrs },
      progressionDeltas: deltas,
      overallAfter: newOverall,
    }
  }

  // Atualizar snapshot no contracts_ledger.academyDrivers
  const existingAcademyDrivers = workingState.contracts_ledger?.academyDrivers || []
  const updatedAcademyDrivers = existingAcademyDrivers.map((ad) => {
    const id = ad.driverId || ad.id
    if (id === session.driverId) {
      const history = ad.trainingHistory ? [...ad.trainingHistory] : []
      history.push({
        date: new Date().toISOString(),
        programName: `TPC (${circuit.nome} - ${simulationResult.totalKm} km)`,
        category: 'Pista Real',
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
          atributos: currentAttrs,
        },
      }
    }
    return ad
  })

  // Se procedural, registrar na memória
  if (driver.id.startsWith('gen_')) {
    registerProceduralDriver({
      ...driver,
      overall: newOverall,
      atributos: currentAttrs,
    })
  }

  workingState = {
    ...workingState,
    contracts_ledger: {
      ...workingState.contracts_ledger,
      tpcSessions: updatedTpcList as any,
      academyTrainings: updatedTrainings,
      academyDrivers: updatedAcademyDrivers,
    },
  }

  return {
    session,
    updatedState: workingState,
    simulationResult,
    homologatedEvent,
    provisionalFpGranted,
    alreadyCompleted: false,
    deltas,
  }
}

/**
 * Cancelar sessão TPC (PLANNED ou ACTIVE -> CANCELLED):
 * - Sem devolução financeira artificial (recurso investido é mantido debitado se ACTIVE);
 * - Libera vagas simultâneas alocadas;
 * - Zero km homologados.
 */
export function cancelTpcSession(
  sessionId: string,
  careerState: CareerStateRecord,
  reason: string = 'Cancelado pelo usuário',
): {
  session: TpcSessionRecord
  updatedState: CareerStateRecord
} {
  const tpcList = getTpcSessions(careerState)
  const sessionIndex = tpcList.findIndex((s) => s.id === sessionId)
  if (sessionIndex === -1) {
    throw new Error(`Sessão ${sessionId} não encontrada.`)
  }
  const session = { ...tpcList[sessionIndex] }

  if (session.status === 'COMPLETED' || session.status === 'CANCELLED') {
    throw new Error(`Sessão já finalizada com status ${session.status}.`)
  }

  session.status = 'CANCELLED'
  session.cancelledAt = new Date().toISOString()
  session.cancellationReason = reason

  const updatedTpc = [...tpcList]
  updatedTpc[sessionIndex] = session

  const existingTrainings = careerState.contracts_ledger?.academyTrainings || []
  const trainingIndex = existingTrainings.findIndex((t) => t.id === session.id)
  let updatedTrainings = [...existingTrainings]
  if (trainingIndex >= 0) {
    updatedTrainings[trainingIndex] = {
      ...updatedTrainings[trainingIndex],
      status: 'CANCELLED',
      cancelledAt: session.cancelledAt,
      cancellationReason: reason,
    }
  }

  const updatedState: CareerStateRecord = {
    ...careerState,
    contracts_ledger: {
      ...careerState.contracts_ledger,
      tpcSessions: updatedTpc as any,
      academyTrainings: updatedTrainings,
    },
  }

  return { session, updatedState }
}
