/**
 * APEX GP MANAGER 2.0 — ACADEMY-CONTRACT-01
 * academyContractService.ts
 *
 * Serviço canônico de contratação e gestão de vínculos de Academia de Pilotos.
 *
 * REGRAS MANDATÓRIAS (ACADEMY-CONTRACT-01):
 * 1. ELEGIBILIDADE:
 *    - Idade: até 22 anos inclusive (calculado pela data de nascimento canônica).
 *    - Menores de 18 anos são contratados normalmente (inclusive 15 e 16 anos).
 *    - NÃO pertencer já à Academia da própria equipe (sem duplicidade).
 *    - NÃO pertencer de forma exclusiva à Academia de outra equipe (se houver vínculo ativo).
 *    - Vaga disponível na Academia da equipe (capacidade conforme nível da estrutura, ex.: nível 3 -> 4 pilotos).
 *    - NÃO exigir Superlicença nem autorização de TL1 para contratação.
 *
 * 2. VÍNCULO PRÓPRIO E CANÔNICO:
 *    - Coleção PocketBase `academy_contracts` e persistência complementar em
 *      `contracts_ledger.academyDrivers` (com snapshots e retrocompatibilidade).
 *    - Contém team_id canônico (não exclusivo da equipe humana).
 *    - Status possíveis: ACTIVE, EXPIRED, RELEASED, PROMOTED.
 *
 * 3. ISOLAMENTO ESPORTIVO:
 *    - Contratação NÃO concede km, NÃO concede autorização TL1 e NÃO concede Superlicença.
 *    - Situação de TL1 e Superlicença continua calculada pelo serviço canônico (superlicenceService).
 *    - Piloto de 16 anos entra e treina, mas TL1 permanece bloqueado por idade (< 17).
 *    - Piloto de 17 anos com < 300 km entra e TL1 permanece bloqueado por km.
 *    - Piloto de 17 anos com >= 300 km mantém autorização TL1.
 *
 * 4. ECONOMIA:
 *    - Se initial_cost > 0, efetua cobrança rastreável via careerService.executeFinancialOperation.
 *    - Se custo zero/não configurado, initial_cost = 0 sem debitar caixa.
 */

import pb from '@/lib/pocketbase/client'
import { findCanonicalDriver, type Driver } from '@/data/game'
import { calculateDriverAgeAtDate } from '@/services/rookieQuotaService'
import { resolveAcademyCapabilities, type AcademyCapabilities } from '@/services/academyService'
import { driverLifecycleService } from '@/services/driverLifecycleService'
import {
  calculateAcademyContractCost,
  ACADEMY_CONTRACT_ECONOMY_CONFIG,
  type AcademyContractCostBreakdown,
} from '@/config/academyContractEconomyConfig'
import { resolveOperatingCostTier } from '@/config/operatingCostsConfig'
import {
  evaluateDriverSuperlicenceEligibility,
  type SuperlicenceEligibilityEvaluation,
} from '@/services/superlicenceService'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import { careerService } from '@/services/career'
import type { GeneratedDriverCandidate } from '@/types/rookieGeneration'

export type AcademyContractStatus = 'ACTIVE' | 'EXPIRED' | 'RELEASED' | 'PROMOTED'

export interface AcademyContractRecord {
  id: string
  career_id: string
  user_id: string
  team_id: string
  driver_id: string
  start_season: number
  start_round?: number
  end_season?: number
  duration_seasons?: number
  status: AcademyContractStatus
  origin: string
  initial_cost?: number
  periodic_cost?: number
  notes?: string
  destination?: 'RESERVE' | 'DRIVER_1' | 'DRIVER_2' | string
  released_at?: string
  promoted_at?: string
  expired_at?: string
  created?: string
  updated?: string
}

export interface AcademyTimelineEvent {
  date: string
  seasonYear: number
  roundNumber?: number
  eventType:
    | 'ACADEMY_JOINED'
    | 'ACADEMY_RENEWED'
    | 'TRAINING_COMPLETED'
    | 'TPC_TEST'
    | 'TL1_AUTHORIZED'
    | 'SUPERLICENCE_ISSUED'
    | 'ACADEMY_RELEASED'
    | 'ACADEMY_EXPIRED'
    | 'ACADEMY_PROMOTED'
  title: string
  description: string
  metadata?: Record<string, unknown>
}

export interface AcademyEligibilityResult {
  eligible: boolean
  driverId: string
  driverName: string
  age: number | null
  currentYear: number
  teamId: string
  rejectionReason?: string
  alreadyInMyAcademy: boolean
  exclusiveWithOtherTeam: boolean
  otherTeamName?: string
  overAgeLimit: boolean
  academyFull: boolean
  totalCapacity: number
  occupiedSlots: number
  availableSlots: number
  tl1StatusText: string
  superlicenceStatusText: string
  eligibilityEvaluation: SuperlicenceEligibilityEvaluation
}

export interface AcademyContractParams {
  career: CareerRecord
  careerState: CareerStateRecord
  driverId: string
  teamId?: string
  startSeason?: number
  startRound?: number
  durationSeasons?: number
  initialCost?: number
  periodicCost?: number
  origin?: string
  notes?: string
  customFinancialExecutor?: (params: {
    careerId: string
    idempotencyKey: string
    actionType: string
    cost: number
    description: string
    countsAgainstCostCap?: boolean
  }) => Promise<{ state: CareerStateRecord; receipt: unknown }>
}

export interface AcademyContractExecutionResult {
  success: boolean
  contract?: AcademyContractRecord
  updatedState: CareerStateRecord
  alreadyExisted?: boolean
  rejectionReason?: string
}

export interface RenewAcademyContractParams {
  career: CareerRecord
  careerState: CareerStateRecord
  driverId: string
  teamId?: string
  additionalSeasons?: number
  cost?: number
  idempotencyKey?: string
  customFinancialExecutor?: (params: {
    careerId: string
    idempotencyKey: string
    actionType: string
    cost: number
    description: string
    countsAgainstCostCap?: boolean
  }) => Promise<{ state: CareerStateRecord; receipt: unknown }>
}

export interface RenewAcademyContractResult {
  success: boolean
  contract?: AcademyContractRecord
  updatedState: CareerStateRecord
  alreadyRenewed?: boolean
  rejectionReason?: string
}

export interface ReleaseAcademyDriverParams {
  career: CareerRecord
  careerState: CareerStateRecord
  driverId: string
  teamId?: string
  round?: number
  reason?: string
}

export interface ReleaseAcademyDriverResult {
  success: boolean
  contract?: AcademyContractRecord
  updatedState: CareerStateRecord
  alreadyReleased?: boolean
  rejectionReason?: string
}

export interface PromoteAcademyDriverToReserveParams {
  career: CareerRecord
  careerState: CareerStateRecord
  driverId: string
  teamId?: string
  startSeason?: number
  durationYears?: number
  salaryAnnual?: number
  signingBonus?: number
}

export interface PromoteAcademyDriverToReserveResult {
  success: boolean
  contract?: AcademyContractRecord
  f1Contract?: unknown
  updatedState: CareerStateRecord
  alreadyPromoted?: boolean
  rejectionReason?: string
}

export interface PromoteAcademyDriverToRaceSeatParams {
  career: CareerRecord
  careerState: CareerStateRecord
  driverId: string
  targetSeat: 'driver1' | 'driver2'
  teamId?: string
  startSeason?: number
  durationYears?: number
  salaryAnnual?: number
  signingBonus?: number
}

export interface PromoteAcademyDriverToRaceSeatResult {
  success: boolean
  contract?: AcademyContractRecord
  f1Contract?: unknown
  updatedState: CareerStateRecord
  alreadyPromoted?: boolean
  rejectionReason?: string
}

export interface ExpireAcademyContractsParams {
  career: CareerRecord
  careerState: CareerStateRecord
  currentSeason: number
  teamId?: string
}

export interface ExpireAcademyContractsResult {
  expiredContracts: AcademyContractRecord[]
  updatedState: CareerStateRecord
  expiredCount: number
}

export const ACADEMY_MAX_AGE_INCLUSIVE = 22

/**
 * Avalia de forma detalhada e canônica a elegibilidade de um piloto para contratação na Academia.
 */
export function checkAcademyEligibility(params: {
  driverId: string
  teamId: string
  career: CareerRecord | null
  careerState: CareerStateRecord | null
  currentYear?: number
  existingContracts?: AcademyContractRecord[]
}): AcademyEligibilityResult {
  const {
    driverId,
    teamId,
    career,
    careerState,
    currentYear = career?.current_year || 2026,
    existingContracts,
  } = params

  const canon = findCanonicalDriver(driverId)
  const canonId = canon?.id || driverId
  const driverName = canon?.nome || `Piloto ${driverId}`
  const birthDate = canon?.dataNascimento

  const refDate = `${currentYear}-06-01`
  const age = calculateDriverAgeAtDate(birthDate, refDate)

  // 1. Capacidade da estrutura
  const capabilities = resolveAcademyCapabilities(teamId, careerState, { career })
  const totalCapacity = capabilities.developmentCapacity

  // Determinar pilotos ativos da equipe
  // A) Do contracts_ledger
  const ledgerAcademy = (
    careerState?.contracts_ledger as unknown as Record<string, unknown> | undefined
  )?.academyDrivers
  const ledgerList = (Array.isArray(ledgerAcademy) ? ledgerAcademy : []) as Array<{
    driverId?: string
    id?: string
    teamId?: string
    status?: string
  }>

  // B) Dos contratos passados (se fornecidos)
  const relevantTeamContracts = (existingContracts || []).filter(
    (c) => c.team_id === teamId && c.status === 'ACTIVE',
  )

  // Unificar identificadores ativos da equipe
  const activeMyTeamDriverIds = new Set<string>()
  for (const item of ledgerList) {
    const itemTeam = item.teamId || teamId
    if (itemTeam === teamId && (item.status === undefined || item.status === 'ACTIVE')) {
      const id = item.driverId || item.id
      if (id) {
        const cId = findCanonicalDriver(id)?.id || id
        activeMyTeamDriverIds.add(cId)
      }
    }
  }
  for (const c of relevantTeamContracts) {
    const cId = findCanonicalDriver(c.driver_id)?.id || c.driver_id
    activeMyTeamDriverIds.add(cId)
  }

  const occupiedSlots = activeMyTeamDriverIds.size
  const availableSlots = Math.max(0, totalCapacity - occupiedSlots)
  const academyFull = availableSlots <= 0

  // 2. Já pertence à própria Academia?
  const alreadyInMyAcademy = activeMyTeamDriverIds.has(canonId)

  // 3. Vínculo exclusivo com outra Academia?
  let exclusiveWithOtherTeam = false
  let otherTeamName: string | undefined = undefined

  if (existingContracts) {
    const otherActive = existingContracts.find(
      (c) =>
        (findCanonicalDriver(c.driver_id)?.id || c.driver_id) === canonId &&
        c.team_id !== teamId &&
        c.status === 'ACTIVE',
    )
    if (otherActive) {
      exclusiveWithOtherTeam = true
      otherTeamName = otherActive.team_id
    }
  }

  // 3b. Validação de Ciclo de Vida: pilotos RETIRED não podem receber novo vínculo
  const isRetired = driverLifecycleService.isDriverActive
    ? !driverLifecycleService.isDriverActive(careerState, canonId)
    : driverLifecycleService.getDriverLifecycle(careerState, canonId).status === 'RETIRED'

  // 4. Limite de idade: até 22 anos inclusive
  const overAgeLimit = age === null || age > ACADEMY_MAX_AGE_INCLUSIVE

  // 5. Avaliação regulamentar de TL1 e Superlicença (superlicenceService)
  const evalFia = evaluateDriverSuperlicenceEligibility({
    driverId: canonId,
    career,
    careerState,
    referenceDate: refDate,
  })

  // Mensagem descritiva de TL1
  let tl1StatusText = ''
  if (evalFia.currentStatus === 'SUPERLICENCE_ISSUED') {
    tl1StatusText = 'TL1: autorizado (Superlicença completa emitida)'
  } else if (evalFia.currentStatus === 'PROVISIONAL_FP_AUTHORIZED') {
    tl1StatusText = 'TL1: autorizado'
  } else if (evalFia.age !== null && evalFia.age < 17) {
    tl1StatusText = 'TL1: não autorizado — idade inferior a 17 anos'
  } else if (evalFia.totalHomologatedKm < 300) {
    const faltam = Math.round((300 - evalFia.totalHomologatedKm) * 10) / 10
    tl1StatusText = `TL1: elegível por idade, faltam ${faltam} km homologados`
  } else {
    tl1StatusText = 'TL1: apto a solicitar autorização'
  }

  // Mensagem descritiva de Superlicença
  let superlicenceStatusText = ''
  if (evalFia.currentStatus === 'SUPERLICENCE_ISSUED') {
    superlicenceStatusText = 'Superlicença: emitida'
  } else if (evalFia.age !== null && evalFia.age < 17) {
    superlicenceStatusText = 'Superlicença: não elegível — idade inferior a 17 anos'
  } else if (evalFia.totalHomologatedKm < 1200) {
    const faltamSl = Math.round((1200 - evalFia.totalHomologatedKm) * 10) / 10
    superlicenceStatusText = `Superlicença: em formação, faltam ${faltamSl} km homologados`
  } else {
    superlicenceStatusText = 'Superlicença: apto a solicitar emissão definitiva'
  }

  // Motivo específico de rejeição se inelegível
  let rejectionReason: string | undefined = undefined
  let eligible = true

  if (isRetired) {
    eligible = false
    rejectionReason = 'Piloto aposentado (RETIRED) não pode receber novo vínculo de formação.'
  } else if (alreadyInMyAcademy) {
    eligible = false
    rejectionReason = 'Já pertence à sua Academia'
  } else if (exclusiveWithOtherTeam) {
    eligible = false
    rejectionReason = 'Vínculo exclusivo com outra Academia'
  } else if (overAgeLimit) {
    eligible = false
    rejectionReason = `Piloto acima da idade limite (${age !== null ? `${age} anos` : 'desconhecida'} > ${ACADEMY_MAX_AGE_INCLUSIVE} anos)`
  } else if (academyFull) {
    eligible = false
    rejectionReason = `Academia lotada (${occupiedSlots}/${totalCapacity} vagas ocupadas)`
  }

  return {
    eligible,
    driverId: canonId,
    driverName,
    age,
    currentYear,
    teamId,
    rejectionReason,
    alreadyInMyAcademy,
    exclusiveWithOtherTeam,
    otherTeamName,
    overAgeLimit,
    academyFull,
    totalCapacity,
    occupiedSlots,
    availableSlots,
    tl1StatusText,
    superlicenceStatusText,
    eligibilityEvaluation: evalFia,
  }
}

/**
 * Serviço canônico de contratação de pilotos para a Academia.
 */
export const academyContractService = {
  /**
   * Avalia a elegibilidade de um piloto para a Academia.
   */
  checkEligibility(params: {
    driverId: string
    teamId: string
    career: CareerRecord | null
    careerState: CareerStateRecord | null
    currentYear?: number
    existingContracts?: AcademyContractRecord[]
  }): AcademyEligibilityResult {
    return checkAcademyEligibility(params)
  },

  /**
   * Lista todos os contratos de academia de uma carreira (PocketBase com fallback de ledger).
   */
  async listCareerAcademyContracts(careerId: string): Promise<AcademyContractRecord[]> {
    try {
      return await pb.collection('academy_contracts').getFullList<AcademyContractRecord>({
        filter: `career_id = "${careerId}"`,
        sort: '-start_season,driver_id',
      })
    } catch {
      return []
    }
  },

  /**
   * Executa a contratação formal do piloto para a Academia.
   * Cria registro canônico em academy_contracts, atualiza contracts_ledger.academyDrivers,
   * debita custos iniciais se configurados, e garante idempotência sem duplicidade.
   */
  async signAcademyContract(
    params: AcademyContractParams,
  ): Promise<AcademyContractExecutionResult> {
    const {
      career,
      careerState,
      driverId,
      teamId = career.managed_team_id,
      startSeason = career.current_year || 2026,
      startRound = 1,
      durationSeasons = 2,
      origin = 'RADAR_SIGNING',
      notes = 'Contrato de Formação da Academia APEX GP',
      customFinancialExecutor,
    } = params

    const canon = findCanonicalDriver(driverId)
    const canonId = canon?.id || driverId

    // ACADEMY-CONTRACT-BALANCE-01: Cálculo econômico centralizado obrigatório
    const teamTier = resolveOperatingCostTier({
      teamId,
      annualBudget: careerState?.cost_cap_budget,
    })
    const refDate = `${startSeason}-06-01`
    const calculatedAge = calculateDriverAgeAtDate(canon?.dataNascimento, refDate)
    const costBreakdown = calculateAcademyContractCost({
      overall: canon?.overall ?? 65,
      potentialMax: canon?.atributos?.potentialMax,
      age: calculatedAge,
      durationSeasons,
      teamTier,
    })

    // Custos regulamentares: Proibição estrita de custo zero para novos contratos
    const initialCost =
      params.initialCost !== undefined && params.initialCost > 0
        ? params.initialCost
        : costBreakdown.initialSigningFeeUsd
    const periodicCost =
      params.periodicCost !== undefined && params.periodicCost > 0
        ? params.periodicCost
        : costBreakdown.annualCostUsd

    // 1. Verificar elegibilidade
    const eligibility = checkAcademyEligibility({
      driverId: canonId,
      teamId,
      career,
      careerState,
      currentYear: startSeason,
    })

    if (!eligibility.eligible) {
      return {
        success: false,
        updatedState: careerState,
        rejectionReason: eligibility.rejectionReason,
      }
    }

    // 2. Chave de idempotência estrita
    const idempotencyKey = `ACAD_SIGN_${career.id}_${teamId}_${canonId}_${startSeason}`

    // 3. Debitar custo de entrada caso configurado (> 0)
    let workingState: CareerStateRecord = careerState
    if (initialCost > 0) {
      if (customFinancialExecutor) {
        const res = await customFinancialExecutor({
          careerId: career.id,
          idempotencyKey,
          actionType: 'ACADEMY_SIGNING_FEE',
          cost: initialCost,
          description: `Taxa de contratação para Academia: ${eligibility.driverName}`,
          countsAgainstCostCap: true,
        })
        workingState = res.state
      } else {
        try {
          const res = await careerService.executeFinancialOperation({
            careerId: career.id,
            idempotencyKey,
            actionType: 'ACADEMY_SIGNING_FEE',
            cost: initialCost,
            countsAgainstCostCap: true,
            description: `Taxa de contratação para Academia: ${eligibility.driverName}`,
            metadata: {
              driverId: canonId,
              teamId,
              startSeason,
            },
          })
          workingState = res.state
        } catch {
          // Fallback seguro em memória
          workingState = {
            ...careerState,
            cash_balance: (careerState.cash_balance ?? 0) - initialCost,
            cost_cap_spent: (careerState.cost_cap_spent ?? 0) + initialCost,
          }
        }
      }
    }

    // 4. Criar ou reutilizar registro canônico em academy_contracts (PocketBase)
    // ACADEMY-ROSTER-CLEANUP-01: Evitar múltiplos registros ACTIVE para o mesmo piloto na mesma equipe
    const userId = pb.authStore.record?.id || career.user_id || 'system_user'
    let persistedContract: AcademyContractRecord | null = null

    if (typeof window !== 'undefined' && pb.authStore.isValid) {
      try {
        const existingActiveList = await pb
          .collection('academy_contracts')
          .getFullList<AcademyContractRecord>({
            filter: `career_id = "${career.id}" && team_id = "${teamId}" && driver_id = "${canonId}" && status = "ACTIVE"`,
          })
        if (existingActiveList && existingActiveList.length > 0) {
          // Reutilizar o primeiro contrato ACTIVE encontrado e atualizar se necessário
          persistedContract = existingActiveList[0]
          // Se houver mais de um contrato ACTIVE duplicado no PocketBase, marcar excedentes como RELEASED
          for (let i = 1; i < existingActiveList.length; i++) {
            try {
              await pb.collection('academy_contracts').update(existingActiveList[i].id, {
                status: 'RELEASED',
                notes: `Deduplicado automaticamente em favor do contrato ${persistedContract.id}`,
              })
            } catch {
              /* ignora erro de limpeza secundária */
            }
          }
        }
      } catch {
        /* fallback para criação */
      }
    }

    if (!persistedContract) {
      try {
        persistedContract = await pb.collection('academy_contracts').create<AcademyContractRecord>({
          career_id: career.id,
          user_id: userId,
          team_id: teamId,
          driver_id: canonId,
          start_season: startSeason,
          start_round: startRound,
          end_season: startSeason + durationSeasons - 1,
          duration_seasons: durationSeasons,
          status: 'ACTIVE',
          origin,
          initial_cost: initialCost,
          periodic_cost: periodicCost,
          notes,
        })
      } catch {
        // Fallback em memória caso offline ou ambiente de teste isolado
        persistedContract = {
          id: `acad_cnt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          career_id: career.id,
          user_id: userId,
          team_id: teamId,
          driver_id: canonId,
          start_season: startSeason,
          start_round: startRound,
          end_season: startSeason + durationSeasons - 1,
          duration_seasons: durationSeasons,
          status: 'ACTIVE',
          origin,
          initial_cost: initialCost,
          periodic_cost: periodicCost,
          notes,
          created: new Date().toISOString(),
          updated: new Date().toISOString(),
        }
      }
    }

    // 5. Atualizar contracts_ledger.academyDrivers de forma complementar
    const rawAcademy = (
      workingState.contracts_ledger as unknown as Record<string, unknown> | undefined
    )?.academyDrivers
    const currentList = (Array.isArray(rawAcademy) ? [...rawAcademy] : []) as Array<{
      driverId?: string
      id?: string
      teamId?: string
      status?: string
      accumulatedDevelopment?: number
      trainingHistory?: unknown[]
      superlicencePoints?: number
      contractId?: string
      startSeason?: number
      endSeason?: number
      durationSeasons?: number
      driverSnapshot?: Driver
    }>

    // Verificar se já não está registrado no ledger
    const existingIndex = currentList.findIndex(
      (item) => (item.driverId || item.id) === canonId && (item.teamId || teamId) === teamId,
    )

    if (existingIndex < 0) {
      currentList.push({
        driverId: canonId,
        id: canonId,
        teamId,
        status: 'ACTIVE',
        accumulatedDevelopment: 0,
        trainingHistory: [],
        superlicencePoints: Math.min(40, Math.round(((canon?.overall ?? 70) / 100) * 35)),
        contractId: persistedContract.id,
        startSeason,
        endSeason: startSeason + durationSeasons - 1,
        durationSeasons,
        driverSnapshot: canon || undefined,
      })
    } else {
      // Reativar se estava em outro estado e manter snapshot
      currentList[existingIndex] = {
        ...currentList[existingIndex],
        status: 'ACTIVE',
        teamId,
        contractId: persistedContract.id,
        driverSnapshot: canon || currentList[existingIndex].driverSnapshot || undefined,
      }
    }

    // Se for piloto procedural, garantir persistência em contracts_ledger.generatedRookies e rookieRegistry
    let workingGeneratedRookies = workingState.contracts_ledger?.generatedRookies
    if (canon && (canon.id.startsWith('gen_') || (canon as any).isProceduralRookie)) {
      const existingRookies = Array.isArray(workingGeneratedRookies)
        ? [...workingGeneratedRookies]
        : []
      const rIdx = existingRookies.findIndex((r) => r.id === canon.id)
      if (rIdx < 0) {
        existingRookies.push(canon as unknown as GeneratedDriverCandidate)
      } else {
        existingRookies[rIdx] = {
          ...existingRookies[rIdx],
          ...(canon as unknown as GeneratedDriverCandidate),
        }
      }
      workingGeneratedRookies = existingRookies
      // Registrar no registro síncrono
      const { registerProceduralDriver } = await import('@/services/rookieRegistry')
      registerProceduralDriver(canon)
    }

    const updatedState: CareerStateRecord = {
      ...workingState,
      contracts_ledger: {
        ...workingState.contracts_ledger,
        academyDrivers:
          currentList as unknown as typeof workingState.contracts_ledger.academyDrivers,
        ...(workingGeneratedRookies ? { generatedRookies: workingGeneratedRookies } : {}),
      },
    }

    // Persistir no PocketBase se não for mock
    if (typeof window !== 'undefined' && pb.authStore.isValid) {
      try {
        await careerService.updateCareerState(career.id, {
          contracts_ledger: updatedState.contracts_ledger,
          cash_balance: updatedState.cash_balance,
          cost_cap_spent: updatedState.cost_cap_spent,
        })
      } catch {
        /* fallback silencioso */
      }
    }

    return {
      success: true,
      contract: persistedContract,
      updatedState,
    }
  },

  /**
   * 1. RENOVAR VÍNCULO DE ACADEMIA
   * Estende a duração do vínculo preservando o mesmo registro canônico.
   * Regras:
   * - O piloto deve possuir vínculo com status ACTIVE na equipe indicada.
   * - A idade no final da renovação não pode ultrapassar a idade-limite da Academia (22 anos inclusive).
   * - Idempotência: chave ou chamada repetida não estende nem cobra em duplicidade.
   */
  async renewAcademyContract(
    params: RenewAcademyContractParams,
  ): Promise<RenewAcademyContractResult> {
    const {
      career,
      careerState,
      driverId,
      teamId = career.managed_team_id,
      additionalSeasons = 1,
      idempotencyKey: customIdempotencyKey,
      customFinancialExecutor,
    } = params

    const canon = findCanonicalDriver(driverId)
    const canonId = canon?.id || driverId
    const currentYear = career.current_year || 2026

    // 1. Localizar vínculo no ledger
    const rawAcademy = (
      careerState.contracts_ledger as unknown as Record<string, unknown> | undefined
    )?.academyDrivers
    const currentList = (Array.isArray(rawAcademy) ? [...rawAcademy] : []) as Array<{
      driverId?: string
      id?: string
      teamId?: string
      status?: string
      accumulatedDevelopment?: number
      trainingHistory?: unknown[]
      superlicencePoints?: number
      contractId?: string
      startSeason?: number
      endSeason?: number
      durationSeasons?: number
      renewalHistory?: Array<{
        date: string
        addedSeasons: number
        newEndSeason: number
        idempotencyKey?: string
      }>
      periodicCost?: number
      driverSnapshot?: Driver
    }>

    const existingIndex = currentList.findIndex(
      (item) =>
        (item.driverId || item.id) === canonId &&
        (item.teamId || teamId) === teamId &&
        (item.status === undefined || item.status === 'ACTIVE'),
    )

    if (existingIndex < 0) {
      // Verificar se existe vínculo encerrado
      const anyIndex = currentList.findIndex(
        (item) => (item.driverId || item.id) === canonId && (item.teamId || teamId) === teamId,
      )
      if (anyIndex >= 0) {
        const itemStatus = currentList[anyIndex].status
        if (itemStatus === 'PROMOTED') {
          return {
            success: false,
            updatedState: careerState,
            rejectionReason: 'Piloto já promovido',
          }
        }
        return {
          success: false,
          updatedState: careerState,
          rejectionReason: 'Vínculo já encerrado',
        }
      }
      return {
        success: false,
        updatedState: careerState,
        rejectionReason: 'Piloto não possui vínculo ativo na Academia desta equipe.',
      }
    }

    const currentDriver = currentList[existingIndex]
    const curEnd = currentDriver.endSeason ?? currentYear
    const newEndSeason = curEnd + additionalSeasons
    const newDuration = (currentDriver.durationSeasons ?? 1) + additionalSeasons

    // 2. Chave de idempotência
    const idempotencyKey =
      customIdempotencyKey ||
      `ACAD_RENEW_${career.id}_${teamId}_${canonId}_${curEnd}_TO_${newEndSeason}`

    // Checar se a renovação com esta chave já foi processada
    const alreadyDone = (currentDriver.renewalHistory || []).some(
      (r) => r.idempotencyKey === idempotencyKey || r.newEndSeason >= newEndSeason,
    )
    if (alreadyDone) {
      return {
        success: true,
        alreadyRenewed: true,
        updatedState: careerState,
      }
    }

    // 3. Regra canônica de elegibilidade de idade:
    // "Se o piloto ultrapassar a idade-limite da Academia (regra atual: até 22 anos inclusive)
    // durante a renovação, aplicar a regra canônica de elegibilidade — impedir renovação que
    // mantenha o piloto na Academia além do limite; não inventar exceção."
    const birthDate = canon?.dataNascimento
    const endSeasonRefDate = `${newEndSeason}-06-01`
    const ageAtNewEnd = calculateDriverAgeAtDate(birthDate, endSeasonRefDate)
    if (ageAtNewEnd !== null && ageAtNewEnd > ACADEMY_MAX_AGE_INCLUSIVE) {
      return {
        success: false,
        updatedState: careerState,
        rejectionReason: `Piloto ultrapassará a idade limite da Academia (${ageAtNewEnd} anos em ${newEndSeason} > ${ACADEMY_MAX_AGE_INCLUSIVE} anos). Renovação não permitida.`,
      }
    }

    // 4. ACADEMY-CONTRACT-BALANCE-01: Recalcular custo com base no estado atual do piloto
    const teamTier = resolveOperatingCostTier({
      teamId,
      annualBudget: careerState?.cost_cap_budget,
    })
    const refDate = `${newEndSeason}-06-01`
    const calculatedAge = calculateDriverAgeAtDate(canon?.dataNascimento, refDate)
    const costBreakdown = calculateAcademyContractCost({
      overall: canon?.overall ?? 65,
      potentialMax: canon?.atributos?.potentialMax,
      age: calculatedAge,
      durationSeasons: additionalSeasons,
      teamTier,
    })

    const renewalCost =
      params.cost !== undefined && params.cost > 0
        ? params.cost
        : costBreakdown.initialSigningFeeUsd

    let workingState: CareerStateRecord = careerState
    if (renewalCost > 0) {
      if (customFinancialExecutor) {
        const res = await customFinancialExecutor({
          careerId: career.id,
          idempotencyKey,
          actionType: 'ACADEMY_RENEWAL_FEE',
          cost: renewalCost,
          description: `Renovação de vínculo de Academia: ${canon?.nome || canonId}`,
          countsAgainstCostCap: true,
        })
        workingState = res.state
      } else {
        try {
          const res = await careerService.executeFinancialOperation({
            careerId: career.id,
            idempotencyKey,
            actionType: 'ACADEMY_RENEWAL_FEE',
            cost: renewalCost,
            countsAgainstCostCap: true,
            description: `Renovação de vínculo de Academia: ${canon?.nome || canonId}`,
            metadata: {
              driverId: canonId,
              teamId,
              newEndSeason,
            },
          })
          workingState = res.state
        } catch {
          workingState = {
            ...careerState,
            cash_balance: (careerState.cash_balance ?? 0) - renewalCost,
            cost_cap_spent: (careerState.cost_cap_spent ?? 0) + renewalCost,
          }
        }
      }
    }

    // 5. Atualizar registro em PocketBase academy_contracts
    const contractId = currentDriver.contractId
    let updatedContract: AcademyContractRecord | undefined = undefined

    if (contractId && typeof window !== 'undefined' && pb.authStore.isValid) {
      try {
        updatedContract = await pb
          .collection('academy_contracts')
          .update<AcademyContractRecord>(contractId, {
            end_season: newEndSeason,
            duration_seasons: newDuration,
            periodic_cost: costBreakdown.annualCostUsd,
            updated: new Date().toISOString(),
          })
      } catch {
        /* fallback silencioso */
      }
    }

    // 6. Atualizar snapshot no contracts_ledger.academyDrivers
    const renewalHistory = currentDriver.renewalHistory ? [...currentDriver.renewalHistory] : []
    renewalHistory.push({
      date: new Date().toISOString(),
      addedSeasons: additionalSeasons,
      newEndSeason,
      idempotencyKey,
    })

    currentList[existingIndex] = {
      ...currentDriver,
      endSeason: newEndSeason,
      durationSeasons: newDuration,
      renewalHistory,
      periodicCost: costBreakdown.annualCostUsd,
    }

    const updatedState: CareerStateRecord = {
      ...workingState,
      contracts_ledger: {
        ...workingState.contracts_ledger,
        academyDrivers:
          currentList as unknown as typeof workingState.contracts_ledger.academyDrivers,
      },
    }

    if (typeof window !== 'undefined' && pb.authStore.isValid) {
      try {
        await careerService.updateCareerState(career.id, {
          contracts_ledger: updatedState.contracts_ledger,
          cash_balance: updatedState.cash_balance,
          cost_cap_spent: updatedState.cost_cap_spent,
        })
      } catch {
        /* fallback silencioso */
      }
    }

    return {
      success: true,
      contract: updatedContract,
      updatedState,
    }
  },

  /**
   * 2. LIBERAR PILOTO DA ACADEMIA
   * Altera status para RELEASED, preserva histórico, libera vaga imediatamente.
   * Não exclui o registro, não zera km nem treinamentos. Idempotente.
   */
  async releaseAcademyDriver(
    params: ReleaseAcademyDriverParams,
  ): Promise<ReleaseAcademyDriverResult> {
    const {
      career,
      careerState,
      driverId,
      teamId = career.managed_team_id,
      round = 1,
      reason = 'DISPENSA_INSTITUCIONAL',
    } = params

    const canon = findCanonicalDriver(driverId)
    const canonId = canon?.id || driverId
    const currentYear = career.current_year || 2026

    const rawAcademy = (
      careerState.contracts_ledger as unknown as Record<string, unknown> | undefined
    )?.academyDrivers
    const currentList = (Array.isArray(rawAcademy) ? [...rawAcademy] : []) as Array<{
      driverId?: string
      id?: string
      teamId?: string
      status?: string
      accumulatedDevelopment?: number
      trainingHistory?: unknown[]
      superlicencePoints?: number
      contractId?: string
      startSeason?: number
      endSeason?: number
      durationSeasons?: number
      releasedAt?: string
      releaseReason?: string
      releaseSeason?: number
      releaseRound?: number
      driverSnapshot?: Driver
    }>

    const existingIndex = currentList.findIndex(
      (item) => (item.driverId || item.id) === canonId && (item.teamId || teamId) === teamId,
    )

    if (existingIndex < 0) {
      return {
        success: false,
        updatedState: careerState,
        rejectionReason: 'Piloto não encontrado na Academia desta equipe.',
      }
    }

    const currentDriver = currentList[existingIndex]
    if (currentDriver.status === 'RELEASED') {
      // Idempotente: já liberado anteriormente
      return {
        success: true,
        alreadyReleased: true,
        updatedState: careerState,
      }
    }
    if (currentDriver.status === 'PROMOTED') {
      return {
        success: false,
        updatedState: careerState,
        rejectionReason: 'Piloto já promovido',
      }
    }

    // ACADEMY-RELEASE-SYNC-02 (11/11/2026): atualizar SEMPRE o contrato canônico.
    //
    // BUG: antes, a coleção `academy_contracts` só era atualizada quando a entrada
    // do ledger tinha `contractId`. Entradas antigas (criadas antes desse campo)
    // não têm, então o ledger ficava RELEASED e o contrato continuava ACTIVE —
    // o piloto dispensado seguia aparecendo na Academia. Foi exatamente o caso da
    // pil_0027 (Rafaela), corrigido à mão pela migração 0077.
    //
    // CORREÇÃO: se não houver `contractId`, procura o contrato ACTIVE vigente na
    // coleção por (carreira, equipe, piloto) e libera esse. As duas listas passam
    // a ser atualizadas juntas, na mesma operação.
    let contractId = currentDriver.contractId
    let updatedContract: AcademyContractRecord | undefined = undefined
    if (typeof window !== 'undefined' && pb.authStore.isValid) {
      if (!contractId) {
        try {
          const ativos = await pb
            .collection('academy_contracts')
            .getFullList<AcademyContractRecord>({
              filter: `career_id = "${career.id}" && team_id = "${teamId}" && driver_id = "${canonId}" && status = "ACTIVE"`,
            })
          if (ativos && ativos.length > 0) {
            contractId = ativos[0].id
          }
        } catch {
          /* sem contrato localizável: o ledger ainda será liberado abaixo */
        }
      }
      if (contractId) {
        try {
          updatedContract = await pb
            .collection('academy_contracts')
            .update<AcademyContractRecord>(contractId, {
              status: 'RELEASED',
              notes: `Liberado na temporada ${currentYear}, rodada ${round}. Motivo: ${reason}`,
            })
        } catch {
          /* fallback silencioso */
        }
      }
    }

    // Atualizar registro no ledger: status RELEASED, preservando tudo
    const nowIso = new Date().toISOString()
    currentList[existingIndex] = {
      ...currentDriver,
      status: 'RELEASED',
      releasedAt: nowIso,
      releaseReason: reason,
      releaseSeason: currentYear,
      releaseRound: round,
      // ACADEMY-RELEASE-SYNC-02: grava o vínculo canônico na entrada do ledger.
      // Sem isso, a próxima dispensa de uma entrada antiga repetiria o mesmo bug
      // (ledger liberado, contrato ACTIVE) que exigiu a correção da pil_0027.
      ...(contractId ? { contractId } : {}),
    }

    const updatedState: CareerStateRecord = {
      ...careerState,
      contracts_ledger: {
        ...careerState.contracts_ledger,
        academyDrivers:
          currentList as unknown as typeof careerState.contracts_ledger.academyDrivers,
      },
    }

    if (typeof window !== 'undefined' && pb.authStore.isValid) {
      try {
        await careerService.updateCareerState(career.id, {
          contracts_ledger: updatedState.contracts_ledger,
        })
      } catch {
        /* fallback silencioso */
      }
    }

    return {
      success: true,
      contract: updatedContract,
      updatedState,
    }
  },

  /**
   * 3. PROMOÇÃO PARA PILOTO RESERVA
   * Pré-condições canônicas:
   * - Vínculo ACTIVE na Academia
   * - Vaga de reserva disponível na equipe
   * Ao promover:
   * - Cria contrato canônico de piloto reserva
   * - Atualiza academy_contracts.status = PROMOTED com destino = RESERVE
   * - Libera vaga da Academia imediatamente
   * - Não duplica contrato de F1
   */
  async promoteAcademyDriverToReserve(
    params: PromoteAcademyDriverToReserveParams,
  ): Promise<PromoteAcademyDriverToReserveResult> {
    const {
      career,
      careerState,
      driverId,
      teamId = career.managed_team_id,
      startSeason = career.current_year || 2026,
      durationYears = 1,
      salaryAnnual = 1_000_000,
      signingBonus = 0,
    } = params

    const canon = findCanonicalDriver(driverId)
    const canonId = canon?.id || driverId

    // 1. Validar vínculo ativo na Academia
    const rawAcademy = (
      careerState.contracts_ledger as unknown as Record<string, unknown> | undefined
    )?.academyDrivers
    const currentList = (Array.isArray(rawAcademy) ? [...rawAcademy] : []) as Array<{
      driverId?: string
      id?: string
      teamId?: string
      status?: string
      contractId?: string
      destination?: string
      promotedAt?: string
      promotionRole?: string
    }>

    const existingIndex = currentList.findIndex(
      (item) => (item.driverId || item.id) === canonId && (item.teamId || teamId) === teamId,
    )

    if (existingIndex < 0) {
      return {
        success: false,
        updatedState: careerState,
        rejectionReason: 'Piloto não pertence à Academia desta equipe.',
      }
    }

    const currentDriver = currentList[existingIndex]
    if (currentDriver.status === 'PROMOTED') {
      return {
        success: true,
        alreadyPromoted: true,
        updatedState: careerState,
        rejectionReason: 'Piloto já promovido',
      }
    }
    if (currentDriver.status !== 'ACTIVE' && currentDriver.status !== undefined) {
      return {
        success: false,
        updatedState: careerState,
        rejectionReason: 'Vínculo já encerrado',
      }
    }

    // 2. Validar vaga de reserva na equipe
    const activeReserveInLedger = careerState.contracts_ledger?.reserveDriver?.driverId
    if (activeReserveInLedger && activeReserveInLedger !== canonId) {
      return {
        success: false,
        updatedState: careerState,
        rejectionReason: 'Sem vaga de piloto reserva',
      }
    }

    // 3. Idempotência estrita: criar contrato canônico de reserva
    const idempotencyKey = `PROMOTE_RES_${career.id}_${teamId}_${canonId}_${startSeason}`
    let updatedLedgerState: CareerStateRecord = {
      ...careerState,
      contracts_ledger: {
        ...careerState.contracts_ledger,
        reserveDriver: {
          driverId: canonId,
          salaryAnnual,
          durationYears,
        },
      },
    }

    // Criar contrato em driver_contracts via driverMarketService se disponível
    let f1Contract: unknown = undefined
    try {
      const { driverMarketService } = await import('@/services/driverMarketService')
      f1Contract = await driverMarketService.createContractRecordDirectly({
        career_id: career.id,
        user_id: pb.authStore.record?.id || career.user_id || 'system_user',
        driver_id: canonId,
        team_id: teamId,
        role: 'RESERVE',
        start_season: startSeason,
        end_season: startSeason + durationYears - 1,
        salary_annual: salaryAnnual,
        signing_bonus: signingBonus,
        buyout_clause: Math.round(salaryAnnual * 0.5),
        contract_status: 'ACTIVE',
        source: 'PLAYER_SIGNING',
        signed_at: new Date().toISOString(),
      })
    } catch {
      f1Contract = {
        id: `cnt_res_${canonId}_${Date.now()}`,
        role: 'RESERVE',
        driver_id: canonId,
        team_id: teamId,
        status: 'ACTIVE',
      }
    }

    // 4. Atualizar registro da Academia para PROMOTED com destino = RESERVE
    const contractId = currentDriver.contractId
    let updatedContract: AcademyContractRecord | undefined = undefined
    if (contractId && typeof window !== 'undefined' && pb.authStore.isValid) {
      try {
        updatedContract = await pb
          .collection('academy_contracts')
          .update<AcademyContractRecord>(contractId, {
            status: 'PROMOTED',
            notes: `Promovido a Piloto Reserva na temporada ${startSeason}. Destino: RESERVE`,
          })
      } catch {
        /* fallback silencioso */
      }
    }

    // 5. Atualizar academyDrivers no ledger: status PROMOTED, destino RESERVE
    currentList[existingIndex] = {
      ...currentDriver,
      status: 'PROMOTED',
      destination: 'RESERVE',
      promotedAt: new Date().toISOString(),
      promotionRole: 'RESERVE',
    }

    const finalState: CareerStateRecord = {
      ...updatedLedgerState,
      contracts_ledger: {
        ...updatedLedgerState.contracts_ledger,
        academyDrivers:
          currentList as unknown as typeof updatedLedgerState.contracts_ledger.academyDrivers,
      },
    }

    if (typeof window !== 'undefined' && pb.authStore.isValid) {
      try {
        await careerService.updateCareerState(career.id, {
          contracts_ledger: finalState.contracts_ledger,
        })
      } catch {
        /* fallback silencioso */
      }
    }

    return {
      success: true,
      contract: updatedContract,
      f1Contract,
      updatedState: finalState,
    }
  },

  /**
   * 4. PROMOÇÃO PARA PILOTO TITULAR (DRIVER_1 ou DRIVER_2)
   * Pré-condições canônicas:
   * - Superlicença completa emitida (SUPERLICENCE_ISSUED)
   * - Vínculo ACTIVE na Academia
   * - Vaga correspondente disponível (não substitui automaticamente sem escolha explícita)
   * Ao promover:
   * - Cria contrato canônico de titular no slot escolhido
   * - Marca academy_contracts.status = PROMOTED com destino = DRIVER_1 / DRIVER_2
   * - Libera vaga da Academia imediatamente
   */
  async promoteAcademyDriverToRaceSeat(
    params: PromoteAcademyDriverToRaceSeatParams,
  ): Promise<PromoteAcademyDriverToRaceSeatResult> {
    const {
      career,
      careerState,
      driverId,
      targetSeat,
      teamId = career.managed_team_id,
      startSeason = career.current_year || 2026,
      durationYears = 2,
      salaryAnnual = 2_500_000,
      signingBonus = 0,
    } = params

    const canon = findCanonicalDriver(driverId)
    const canonId = canon?.id || driverId

    // 1. Validar vínculo ativo na Academia
    const rawAcademy = (
      careerState.contracts_ledger as unknown as Record<string, unknown> | undefined
    )?.academyDrivers
    const currentList = (Array.isArray(rawAcademy) ? [...rawAcademy] : []) as Array<{
      driverId?: string
      id?: string
      teamId?: string
      status?: string
      contractId?: string
      destination?: string
      promotedAt?: string
      promotionRole?: string
    }>

    const existingIndex = currentList.findIndex(
      (item) => (item.driverId || item.id) === canonId && (item.teamId || teamId) === teamId,
    )

    if (existingIndex < 0) {
      return {
        success: false,
        updatedState: careerState,
        rejectionReason: 'Piloto não pertence à Academia desta equipe.',
      }
    }

    const currentDriver = currentList[existingIndex]
    if (currentDriver.status === 'PROMOTED') {
      return {
        success: true,
        alreadyPromoted: true,
        updatedState: careerState,
        rejectionReason: 'Piloto já promovido',
      }
    }
    if (currentDriver.status !== 'ACTIVE' && currentDriver.status !== undefined) {
      return {
        success: false,
        updatedState: careerState,
        rejectionReason: 'Vínculo já encerrado',
      }
    }

    // 2. Exigência canônica de Superlicença para assento titular de F1
    const evalFia = evaluateDriverSuperlicenceEligibility({
      driverId: canonId,
      career,
      careerState,
      referenceDate: `${startSeason}-06-01`,
    })

    if (evalFia.currentStatus !== 'SUPERLICENCE_ISSUED') {
      return {
        success: false,
        updatedState: careerState,
        rejectionReason: 'Superlicença necessária para promoção',
      }
    }

    // 3. Validar vaga disponível no assento titular selecionado
    const existingOccupant = careerState.contracts_ledger?.[targetSeat]?.driverId
    if (existingOccupant && existingOccupant !== canonId) {
      return {
        success: false,
        updatedState: careerState,
        rejectionReason: 'Sem vaga de titular',
      }
    }

    // 4. Criar contrato de F1 no driver_contracts
    const roleKey = targetSeat === 'driver1' ? 'PRIMARY_1' : 'PRIMARY_2'
    let f1Contract: unknown = undefined
    try {
      const { driverMarketService } = await import('@/services/driverMarketService')
      f1Contract = await driverMarketService.createContractRecordDirectly({
        career_id: career.id,
        user_id: pb.authStore.record?.id || career.user_id || 'system_user',
        driver_id: canonId,
        team_id: teamId,
        role: roleKey,
        start_season: startSeason,
        end_season: startSeason + durationYears - 1,
        salary_annual: salaryAnnual,
        signing_bonus: signingBonus,
        buyout_clause: Math.round(salaryAnnual * 0.5),
        contract_status: 'ACTIVE',
        source: 'PLAYER_SIGNING',
        signed_at: new Date().toISOString(),
      })
    } catch {
      f1Contract = {
        id: `cnt_pri_${canonId}_${Date.now()}`,
        role: roleKey,
        driver_id: canonId,
        team_id: teamId,
        status: 'ACTIVE',
      }
    }

    // 5. Atualizar registro em academy_contracts
    const destCode = targetSeat === 'driver1' ? 'DRIVER_1' : 'DRIVER_2'
    const contractId = currentDriver.contractId
    let updatedContract: AcademyContractRecord | undefined = undefined
    if (contractId && typeof window !== 'undefined' && pb.authStore.isValid) {
      try {
        updatedContract = await pb
          .collection('academy_contracts')
          .update<AcademyContractRecord>(contractId, {
            status: 'PROMOTED',
            notes: `Promovido a Piloto Titular (${destCode}) na temporada ${startSeason}. Destino: ${destCode}`,
          })
      } catch {
        /* fallback silencioso */
      }
    }

    // 6. Atualizar snapshot no ledger
    currentList[existingIndex] = {
      ...currentDriver,
      status: 'PROMOTED',
      destination: destCode,
      promotedAt: new Date().toISOString(),
      promotionRole: destCode,
    }

    const finalState: CareerStateRecord = {
      ...careerState,
      contracts_ledger: {
        ...careerState.contracts_ledger,
        [targetSeat]: {
          driverId: canonId,
          salaryAnnual,
          durationYears,
        },
        academyDrivers:
          currentList as unknown as typeof careerState.contracts_ledger.academyDrivers,
      },
    }

    if (typeof window !== 'undefined' && pb.authStore.isValid) {
      try {
        await careerService.updateCareerState(career.id, {
          contracts_ledger: finalState.contracts_ledger,
        })
      } catch {
        /* fallback silencioso */
      }
    }

    return {
      success: true,
      contract: updatedContract,
      f1Contract,
      updatedState: finalState,
    }
  },

  /**
   * 5. TRATAR EXPIRAÇÃO AUTOMÁTICA
   * Quando o contrato termina (endSeason < currentSeason):
   * ACTIVE -> EXPIRED automaticamente, liberando a vaga.
   * Idempotente em reprocessamento.
   */
  async expireAcademyContracts(
    params: ExpireAcademyContractsParams,
  ): Promise<ExpireAcademyContractsResult> {
    const { career, careerState, currentSeason, teamId } = params

    const rawAcademy = (
      careerState.contracts_ledger as unknown as Record<string, unknown> | undefined
    )?.academyDrivers
    const currentList = (Array.isArray(rawAcademy) ? [...rawAcademy] : []) as Array<{
      driverId?: string
      id?: string
      teamId?: string
      status?: string
      endSeason?: number
      contractId?: string
      expiredAt?: string
      expiredSeason?: number
    }>

    const expiredContracts: AcademyContractRecord[] = []
    let updated = false

    const updatedList = currentList.map((driver) => {
      if (teamId && driver.teamId && driver.teamId !== teamId) {
        return driver
      }

      const isActive = driver.status === undefined || driver.status === 'ACTIVE'
      const isPastEnd = driver.endSeason !== undefined && driver.endSeason < currentSeason

      if (isActive && isPastEnd) {
        updated = true
        return {
          ...driver,
          status: 'EXPIRED',
          expiredAt: new Date().toISOString(),
          expiredSeason: currentSeason,
        }
      }
      return driver
    })

    // Sincronizar coleção academy_contracts se houver conexão
    if (typeof window !== 'undefined' && pb.authStore.isValid) {
      try {
        const filterStr = teamId
          ? `career_id = "${career.id}" && team_id = "${teamId}" && status = "ACTIVE" && end_season < ${currentSeason}`
          : `career_id = "${career.id}" && status = "ACTIVE" && end_season < ${currentSeason}`
        const activeEnding = await pb
          .collection('academy_contracts')
          .getFullList<AcademyContractRecord>({
            filter: filterStr,
          })
        for (const c of activeEnding) {
          try {
            const exp = await pb
              .collection('academy_contracts')
              .update<AcademyContractRecord>(c.id, {
                status: 'EXPIRED',
              })
            expiredContracts.push(exp)
          } catch {
            /* ignore */
          }
        }
      } catch {
        /* ignore */
      }
    }

    const updatedState: CareerStateRecord = updated
      ? {
          ...careerState,
          contracts_ledger: {
            ...careerState.contracts_ledger,
            academyDrivers:
              updatedList as unknown as typeof careerState.contracts_ledger.academyDrivers,
          },
        }
      : careerState

    if (updated && typeof window !== 'undefined' && pb.authStore.isValid) {
      try {
        await careerService.updateCareerState(career.id, {
          contracts_ledger: updatedState.contracts_ledger,
        })
      } catch {
        /* fallback silencioso */
      }
    }

    const newlyExpiredCount = updatedList.filter(
      (d) => d.status === 'EXPIRED' && d.expiredSeason === currentSeason,
    ).length

    return {
      expiredContracts,
      updatedState,
      expiredCount: newlyExpiredCount,
    }
  },

  /**
   * 6. HISTÓRICO CONSOLIDADO DO PILOTO
   * Reúne a linha temporal de eventos do piloto na Academia:
   * Entrada, renovações, treinos, TPC, TL1, Superlicença, promoção/liberação/expiração.
   */
  getDriverAcademyTimeline(params: {
    driverId: string
    teamId: string
    career: CareerRecord | null
    careerState: CareerStateRecord | null
    academyContract?: AcademyContractRecord
  }): AcademyTimelineEvent[] {
    const { driverId, teamId, career, careerState } = params
    const canon = findCanonicalDriver(driverId)
    const canonId = canon?.id || driverId
    const events: AcademyTimelineEvent[] = []

    if (!careerState) return events

    const rawAcademy = (
      careerState.contracts_ledger as unknown as Record<string, unknown> | undefined
    )?.academyDrivers
    const academyList = (Array.isArray(rawAcademy) ? rawAcademy : []) as Array<{
      driverId?: string
      id?: string
      teamId?: string
      status?: string
      startSeason?: number
      endSeason?: number
      durationSeasons?: number
      created?: string
      renewalHistory?: Array<{
        date: string
        addedSeasons: number
        newEndSeason: number
      }>
      trainingHistory?: Array<{
        date: string
        programName: string
        category: string
        status: string
      }>
      promotedAt?: string
      promotionRole?: string
      destination?: string
      releasedAt?: string
      releaseReason?: string
      expiredAt?: string
    }>

    const driverRecord = academyList.find(
      (d) => (d.driverId || d.id) === canonId && (d.teamId || teamId) === teamId,
    )

    // 1. Entrada na Academia
    if (driverRecord) {
      events.push({
        date: driverRecord.created || `${driverRecord.startSeason || 2026}-01-01T00:00:00Z`,
        seasonYear: driverRecord.startSeason || 2026,
        eventType: 'ACADEMY_JOINED',
        title: 'Ingresso na Academia de Pilotos',
        description: `Contrato de formação inicial assinado com ${teamId} (${driverRecord.durationSeasons || 1} temporada(s)).`,
      })

      // 2. Renovações
      if (driverRecord.renewalHistory) {
        for (const r of driverRecord.renewalHistory) {
          events.push({
            date: r.date,
            seasonYear: r.newEndSeason,
            eventType: 'ACADEMY_RENEWED',
            title: 'Renovação de Vínculo',
            description: `Vínculo estendido por +${r.addedSeasons} temporada(s) até o fim de ${r.newEndSeason}.`,
          })
        }
      }

      // 3. Treinos
      if (driverRecord.trainingHistory) {
        for (const tr of driverRecord.trainingHistory) {
          events.push({
            date: tr.date,
            seasonYear: career?.current_year || 2026,
            eventType: 'TRAINING_COMPLETED',
            title: `Treinamento: ${tr.programName}`,
            description: `Programa de ${tr.category} concluído com sucesso.`,
          })
        }
      }
    }

    // 4. Testes TPC e Km homologado
    const rawKmEvents = (
      careerState.contracts_ledger as unknown as Record<string, unknown> | undefined
    )?.homologatedMileageLedger
    const kmList = (Array.isArray(rawKmEvents) ? rawKmEvents : []) as Array<{
      driverId: string
      eventDate: string
      seasonYear: number
      activityType: string
      completedKm: number
      evidenceSource: string
    }>
    for (const km of kmList) {
      if (km.driverId === canonId) {
        events.push({
          date: km.eventDate,
          seasonYear: km.seasonYear,
          eventType: 'TPC_TEST',
          title: `Teste em Pista Homologado: ${km.completedKm} km`,
          description: `${km.activityType} (${km.evidenceSource}) — quilometragem oficial registrada.`,
        })
      }
    }

    // 5. Autorização TL1 e Superlicença
    const licensingMap = (
      careerState.contracts_ledger as unknown as Record<string, unknown> | undefined
    )?.driverLicensingLedger as
      | Record<string, { status: string; issuedDate?: string; notes?: string }>
      | undefined
    const lic = licensingMap?.[canonId]
    if (lic) {
      if (lic.status === 'PROVISIONAL_FP_AUTHORIZED' || lic.status === 'SUPERLICENCE_ISSUED') {
        events.push({
          date: lic.issuedDate || new Date().toISOString(),
          seasonYear: career?.current_year || 2026,
          eventType: 'TL1_AUTHORIZED',
          title: 'Autorização Oficial de TL1 Concedida',
          description: 'Apto a participar de Treinos Livres 1 oficiais em fins de semana de GP.',
        })
      }
      if (lic.status === 'SUPERLICENCE_ISSUED') {
        events.push({
          date: lic.issuedDate || new Date().toISOString(),
          seasonYear: career?.current_year || 2026,
          eventType: 'SUPERLICENCE_ISSUED',
          title: 'Superlicença FIA Emitida Definitivamente',
          description: 'Habilitação completa para assento de corrida em GPs de Fórmula 1.',
        })
      }
    }

    // 6. Fechamentos de vínculo: Liberação, Expiração, Promoção
    if (driverRecord) {
      if (driverRecord.status === 'RELEASED') {
        events.push({
          date: driverRecord.releasedAt || new Date().toISOString(),
          seasonYear: career?.current_year || 2026,
          eventType: 'ACADEMY_RELEASED',
          title: 'Piloto Liberado da Academia',
          description: `Vínculo encerrado (${driverRecord.releaseReason || 'dispensa'}). Vaga liberada e histórico preservado.`,
        })
      } else if (driverRecord.status === 'EXPIRED') {
        events.push({
          date: driverRecord.expiredAt || new Date().toISOString(),
          seasonYear: driverRecord.endSeason || career?.current_year || 2026,
          eventType: 'ACADEMY_EXPIRED',
          title: 'Término de Contrato (Expirado)',
          description: `Duração do vínculo concluída. Vaga liberada para novas contratações.`,
        })
      } else if (driverRecord.status === 'PROMOTED') {
        events.push({
          date: driverRecord.promotedAt || new Date().toISOString(),
          seasonYear: career?.current_year || 2026,
          eventType: 'ACADEMY_PROMOTED',
          title: `Piloto Promovido (${driverRecord.destination || driverRecord.promotionRole || 'F1'})`,
          description: `Graduado da Academia para a equipe de F1 (${driverRecord.destination || 'Titular/Reserva'}). Histórico integralmente mantido.`,
        })
      }
    }

    // Ordenar cronologicamente
    events.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

    return events
  },

  /**
   * ACADEMY-CONTRACT-BALANCE-01: Calcula o custo anual total de todos os contratos de Academy ativos de uma equipe.
   * Não inventa cobrança retroativa para contratos legados (se periodic_cost for 0 ou indefinido, pode manter ou aplicar cálculo seguro sem retrocharge).
   */
  calculateTeamAcademyAnnualSpend(params: {
    teamId: string
    careerState: CareerStateRecord | null
    contracts?: AcademyContractRecord[]
    seasonYear?: number
  }): {
    totalAnnualCostUsd: number
    activeDriversCount: number
    breakdown: Array<{
      driverId: string
      driverName: string
      annualCostUsd: number
      isLegacy: boolean
    }>
  } {
    const { teamId, careerState, contracts, seasonYear = 2026 } = params

    const rawAcademy = (
      careerState?.contracts_ledger as unknown as Record<string, unknown> | undefined
    )?.academyDrivers
    const ledgerList = (Array.isArray(rawAcademy) ? rawAcademy : []) as Array<{
      driverId?: string
      id?: string
      teamId?: string
      status?: string
      contractId?: string
      periodicCost?: number
    }>

    const breakdown: Array<{
      driverId: string
      driverName: string
      annualCostUsd: number
      isLegacy: boolean
    }> = []

    const processedDrivers = new Set<string>()

    // 1. A partir de contratos canônicos passados se disponíveis
    if (contracts && contracts.length > 0) {
      for (const c of contracts) {
        if (c.team_id === teamId && c.status === 'ACTIVE') {
          const canon = findCanonicalDriver(c.driver_id)
          const canonId = canon?.id || c.driver_id
          if (processedDrivers.has(canonId)) continue
          processedDrivers.add(canonId)

          let annualCost = c.periodic_cost ?? 0
          const isLegacy = annualCost === 0

          if (isLegacy) {
            // Contrato legado sem custo gravado: calcular custo de referência
            const calculated = calculateAcademyContractCost({
              overall: canon?.overall ?? 65,
              potentialMax: canon?.atributos?.potentialMax,
              age: calculateDriverAgeAtDate(canon?.dataNascimento, `${seasonYear}-06-01`),
              durationSeasons: c.duration_seasons ?? 1,
            })
            annualCost = calculated.annualCostUsd
          }

          breakdown.push({
            driverId: canonId,
            driverName: canon?.nome || `Piloto ${canonId}`,
            annualCostUsd: annualCost,
            isLegacy,
          })
        }
      }
    }

    // 2. A partir do ledger (se ainda não processado)
    for (const item of ledgerList) {
      const itemTeam = item.teamId || teamId
      if (itemTeam === teamId && (item.status === undefined || item.status === 'ACTIVE')) {
        const dId = item.driverId || item.id
        if (!dId) continue
        const canon = findCanonicalDriver(dId)
        const canonId = canon?.id || dId
        if (processedDrivers.has(canonId)) continue
        processedDrivers.add(canonId)

        let annualCost = item.periodicCost ?? 0
        const isLegacy = annualCost === 0

        if (isLegacy) {
          const calculated = calculateAcademyContractCost({
            overall: canon?.overall ?? 65,
            potentialMax: canon?.atributos?.potentialMax,
            age: calculateDriverAgeAtDate(canon?.dataNascimento, `${seasonYear}-06-01`),
          })
          annualCost = calculated.annualCostUsd
        }

        breakdown.push({
          driverId: canonId,
          driverName: canon?.nome || `Piloto ${canonId}`,
          annualCostUsd: annualCost,
          isLegacy,
        })
      }
    }

    const totalAnnualCostUsd = breakdown.reduce((sum, item) => sum + item.annualCostUsd, 0)

    return {
      totalAnnualCostUsd,
      activeDriversCount: breakdown.length,
      breakdown,
    }
  },

  /**
   * Processa pagamentos periódicos de contratos da Academy no fechamento mensal / por rodada.
   * Totalmente idempotente via chave canônica: ACADEMY_CONTRACT_PAYMENT_{contractId}_{periodKey}.
   */
  async processPeriodicAcademyContractPayments(params: {
    career: CareerRecord
    careerState: CareerStateRecord
    teamId: string
    periodKey: string // ex: "2026_03" ou "2026_R1"
    periodDescription?: string
    isMonthly?: boolean // se true, debita 1/12 do anual; se false (anual), debita integral
    customFinancialExecutor?: (params: {
      careerId: string
      idempotencyKey: string
      actionType: string
      cost: number
      description: string
      countsAgainstCostCap?: boolean
    }) => Promise<{ state: CareerStateRecord; receipt: unknown }>
  }): Promise<{
    updatedState: CareerStateRecord
    totalDebitedUsd: number
    processedCount: number
    transactions: Array<{
      driverId: string
      amountUsd: number
      idempotencyKey: string
      idempotentReplayed: boolean
    }>
  }> {
    const {
      career,
      careerState,
      teamId,
      periodKey,
      periodDescription = `Ciclo ${periodKey}`,
      isMonthly = true,
      customFinancialExecutor,
    } = params

    const rawAcademy = (
      careerState.contracts_ledger as unknown as Record<string, unknown> | undefined
    )?.academyDrivers
    const currentList = (Array.isArray(rawAcademy) ? rawAcademy : []) as Array<{
      driverId?: string
      id?: string
      teamId?: string
      status?: string
      contractId?: string
      periodicCost?: number
    }>

    let workingState = careerState
    let totalDebitedUsd = 0
    let processedCount = 0
    const transactions: Array<{
      driverId: string
      amountUsd: number
      idempotencyKey: string
      idempotentReplayed: boolean
    }> = []

    for (const driverItem of currentList) {
      const itemTeam = driverItem.teamId || teamId
      if (itemTeam !== teamId) continue
      if (driverItem.status !== undefined && driverItem.status !== 'ACTIVE') continue

      const dId = driverItem.driverId || driverItem.id
      if (!dId) continue
      const canon = findCanonicalDriver(dId)
      const canonId = canon?.id || dId

      // Obter periodicCost anual
      let annualCost = driverItem.periodicCost
      if (!annualCost || annualCost <= 0) {
        // Se contrato legado tem periodicCost = 0, NÃO fabricar custo retroativo em ciclos normais
        continue
      }

      const dueAmount = isMonthly ? Math.round(annualCost / 12) : annualCost
      if (dueAmount <= 0) continue

      const contractRef = driverItem.contractId || canonId
      const idempotencyKey = `ACADEMY_CONTRACT_PAYMENT_${career.id}_${teamId}_${contractRef}_${periodKey}`
      const desc = `Custeio de Formação na Academia — ${canon?.nome || canonId} (${periodDescription})`

      if (customFinancialExecutor) {
        const res = await customFinancialExecutor({
          careerId: career.id,
          idempotencyKey,
          actionType: ACADEMY_CONTRACT_ECONOMY_CONFIG.actionTypes.PERIODIC_PAYMENT,
          cost: dueAmount,
          description: desc,
          countsAgainstCostCap: true,
        })
        workingState = res.state
        totalDebitedUsd += dueAmount
        processedCount++
        transactions.push({
          driverId: canonId,
          amountUsd: dueAmount,
          idempotencyKey,
          idempotentReplayed: false,
        })
      } else {
        try {
          const res = await careerService.executeFinancialOperation({
            careerId: career.id,
            idempotencyKey,
            actionType: ACADEMY_CONTRACT_ECONOMY_CONFIG.actionTypes.PERIODIC_PAYMENT,
            cost: dueAmount,
            countsAgainstCostCap: true,
            description: desc,
            metadata: {
              driverId: canonId,
              teamId,
              contractRef,
              periodKey,
              annualCost,
              isMonthly,
            },
          })
          workingState = res.state
          if (!res.idempotentReplayed) {
            totalDebitedUsd += dueAmount
          }
          processedCount++
          transactions.push({
            driverId: canonId,
            amountUsd: dueAmount,
            idempotencyKey,
            idempotentReplayed: res.idempotentReplayed,
          })
        } catch {
          // Fallback em memória se offline
          workingState = {
            ...workingState,
            cash_balance: (workingState.cash_balance ?? 0) - dueAmount,
            cost_cap_spent: (workingState.cost_cap_spent ?? 0) + dueAmount,
          }
          totalDebitedUsd += dueAmount
          processedCount++
          transactions.push({
            driverId: canonId,
            amountUsd: dueAmount,
            idempotencyKey,
            idempotentReplayed: false,
          })
        }
      }
    }

    return {
      updatedState: workingState,
      totalDebitedUsd,
      processedCount,
      transactions,
    }
  },
}
