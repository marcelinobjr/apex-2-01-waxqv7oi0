/**
 * Serviço de Integração Anual de Novatos (ROOKIE-GEN-01C1)
 *
 * Responsável pelo dimensionamento dinâmico determinístico, controle de safra anual persistente,
 * prevenção de geração duplicada por identidade lógica (carreira + temporada) e incorporação
 * de novatos ao estado da carreira durante a transição anual canônica.
 */

import {
  ROOKIE_GEN_ALGORITHM_VERSION,
  generateRookieClass,
  rookieGenerationService,
} from '@/services/rookieGenerationService'
import { registerProceduralDrivers } from '@/services/rookieRegistry'
import { evaluateRookieEligibility } from '@/services/rookieQuotaService'
import { drivers } from '@/data/game'
import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import type { AnnualRookieBatchRecord, GeneratedDriverCandidate } from '@/types/rookieGeneration'

export interface RookiePopulationBreakdown {
  totalRookiesAvailable: number
  canonicalStaticRookies: number
  persistedProceduralRookies: number
  eligibleFreeAgents: number
  contractedReserveDrivers: number
}

export interface RookieDimensioningFactors {
  carsCount: number
  teamsCount: number
  demandFactor: number // Carros * cota estimada de novatos
  currentAvailableRookies: number
  replacementNeed: number
  calculatedCount: number
}

export interface AnnualRookieBatchResult {
  alreadyGenerated: boolean
  careerId: string
  targetSeasonYear: number
  algorithmVersion: string
  batchRecord?: AnnualRookieBatchRecord
  rookiesGenerated: GeneratedDriverCandidate[]
  contractsLedgerUpdated: boolean
}

/**
 * Validador canônico de elegibilidade por idade e GPs disputados.
 * Utiliza evaluateRookieEligibility de rookieQuotaService garantindo
 * conformidade com o regulamento oficial (Art. 32.4 / FIA FP Quota).
 */
export function isDriverEligibleRookie(
  driverId: string,
  rookieMaxAge: number = 22,
  sessionDate: Date | string = '2026-03-01T00:00:00.000Z',
  career?: CareerRecord,
  careerState?: CareerStateRecord | null,
): boolean {
  const fallbackCareer: CareerRecord =
    career ||
    ({
      id: 'career_check',
      user_id: 'usr_check',
      name: 'Carreira Check',
      initial_year: 2026,
      current_year: 2026,
      universe_type: '22_cars',
      manager_archetype_id: 'engenheiro',
      managed_team_id: 'team_01',
      managed_team_power_factor: 100,
      master_seed: 'SEED_CHECK',
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    } as CareerRecord)

  const result = evaluateRookieEligibility({
    driverId,
    teamId: fallbackCareer.managed_team_id,
    sessionDate,
    rookieMaxAge,
    career: fallbackCareer,
    careerState,
  })
  return result.isEligible
}

/**
 * Analisa a população atual de novatos na carreira e mercado.
 * Considera os 188 pilotos estáticos canônicos e os novatos procedurais já persistidos.
 */
export function getAvailableRookiesCount(
  career: CareerRecord,
  state: CareerStateRecord | null,
  referenceDateIso?: string,
): RookiePopulationBreakdown {
  const rookieMaxAge = career.rookie_max_age || 22
  const targetDate = referenceDateIso || `${career.current_year || 2026}-03-01T00:00:00.000Z`

  // 1. Pilotos estáticos elegíveis
  const staticEligible = drivers.filter((d) =>
    isDriverEligibleRookie(d.id, rookieMaxAge, targetDate, career, state),
  )

  // 2. Pilotos procedurais elegíveis persistidos no contracts_ledger
  const existingProcedural: GeneratedDriverCandidate[] =
    (state?.contracts_ledger?.generatedRookies as GeneratedDriverCandidate[]) || []
  const proceduralEligible = existingProcedural.filter((d) =>
    isDriverEligibleRookie(d.id, rookieMaxAge, targetDate, career, state),
  )

  // 3. Pilotos atualmente contratados como titular ou reserva na equipe do jogador
  const ledger = state?.contracts_ledger
  const contractedIds = new Set<string>()
  if (ledger?.driver1?.driverId) contractedIds.add(ledger.driver1.driverId)
  if (ledger?.driver2?.driverId) contractedIds.add(ledger.driver2.driverId)
  if (ledger?.reserveDriver?.driverId) contractedIds.add(ledger.reserveDriver.driverId)

  const allEligible = [...staticEligible, ...proceduralEligible]
  const freeAgentsEligible = allEligible.filter((d) => !contractedIds.has(d.id))
  const contractedReserve = allEligible.filter((d) => contractedIds.has(d.id))

  return {
    totalRookiesAvailable: allEligible.length,
    canonicalStaticRookies: staticEligible.length,
    persistedProceduralRookies: proceduralEligible.length,
    eligibleFreeAgents: freeAgentsEligible.length,
    contractedReserveDrivers: contractedReserve.length,
  }
}

/**
 * Fórmula determinística de dimensionamento da safra anual:
 *
 * Dim = clamp( minBatch, maxBatch, BaseDemanda + Reposição - ExcedenteDisponível )
 *
 * Parâmetros por universo regulamentar:
 * - 22 carros (11 equipes): Base = 4, AlvoEstoque = 10..14. Safra típica: 4 pilotos. Limites: [2, 6]
 * - 44 carros (22 equipes): Base = 7, AlvoEstoque = 20..26. Safra típica: 7 pilotos. Limites: [4, 10]
 * - 66 carros (33 equipes): Base = 10, AlvoEstoque = 30..38. Safra típica: 10 pilotos. Limites: [6, 14]
 *
 * Ajustes:
 * - Se a população disponível for menor que o piso de reposição, compensa proporcionalmente.
 * - Se a população acumulada for excessiva, reduz a safra até o limite mínimo para evitar inflação.
 */
export function calculateAnnualRookieClassSize(
  universeType: string = '22_cars',
  currentAvailableRookies: number = 0,
): { count: number; factors: RookieDimensioningFactors } {
  let carsCount = 22
  let teamsCount = 11
  let baseDemand = 4
  let targetReservePool = 10
  let minBatch = 2
  let maxBatch = 6

  if (universeType === '44_cars' || universeType === '44' || universeType === 'universe_44') {
    carsCount = 44
    teamsCount = 22
    baseDemand = 7
    targetReservePool = 22
    minBatch = 4
    maxBatch = 10
  } else if (
    universeType === '66_cars' ||
    universeType === '66' ||
    universeType === 'universe_66'
  ) {
    carsCount = 66
    teamsCount = 33
    baseDemand = 10
    targetReservePool = 33
    minBatch = 6
    maxBatch = 14
  }

  // Deficit ou excedente em relação ao pool de reposição ideal
  const poolBalance = targetReservePool - currentAvailableRookies
  // Ajuste amortizado: adiciona até +2 pilotos se houver deficit, ou subtrai até -2 se houver excedente
  const adjustment = Math.max(-2, Math.min(2, Math.round(poolBalance * 0.25)))

  const rawCount = baseDemand + adjustment
  const count = Math.max(minBatch, Math.min(maxBatch, rawCount))

  return {
    count,
    factors: {
      carsCount,
      teamsCount,
      demandFactor: baseDemand,
      currentAvailableRookies,
      replacementNeed: poolBalance,
      calculatedCount: count,
    },
  }
}

/**
 * Verifica se já existe safra gerada para o par lógico (careerId, targetSeasonYear).
 * A identidade lógica (carreira + temporada) impede segunda geração para o mesmo par,
 * mesmo que a versão do algoritmo mude no futuro.
 */
export function hasAnnualRookieBatchForSeason(
  state: CareerStateRecord | null,
  careerId: string,
  targetSeasonYear: number,
): boolean {
  if (!state?.contracts_ledger?.annualRookieBatches) {
    return false
  }

  return state.contracts_ledger.annualRookieBatches.some(
    (b) => b.careerId === careerId && b.targetSeasonYear === targetSeasonYear,
  )
}

/**
 * Gera e incorpora a safra de novatos para uma transição de temporada.
 *
 * GERAÇÃO SOMENTE na transição anual autorizada.
 * Idempotente: se já existir safra para (careerId, targetSeasonYear), retorna sem gerar novamente.
 */
export function generateAndIncorporateAnnualRookies(params: {
  career: CareerRecord
  state: CareerStateRecord | null
  targetSeasonYear: number
  algorithmVersion?: string
}): {
  updatedLedger: ContractsLedger
  batchRecord: AnnualRookieBatchRecord
  newRookies: GeneratedDriverCandidate[]
  alreadyGenerated: boolean
} {
  const {
    career,
    state,
    targetSeasonYear,
    algorithmVersion = ROOKIE_GEN_ALGORITHM_VERSION,
  } = params

  const existingLedger: ContractsLedger = state?.contracts_ledger
    ? structuredClone(state.contracts_ledger)
    : {
        driver1: { driverId: 'driver_0001', salaryAnnual: 10_000_000, durationYears: 1 },
        driver2: { driverId: 'driver_0002', salaryAnnual: 5_000_000, durationYears: 1 },
        engineSupplier: { engineId: 'eng_001', costAnnual: 15_000_000, durationYears: 1 },
        generatedRookies: [],
        annualRookieBatches: [],
      }

  if (!existingLedger.generatedRookies) {
    existingLedger.generatedRookies = []
  }
  if (!existingLedger.annualRookieBatches) {
    existingLedger.annualRookieBatches = []
  }

  // 1. Verificação de identidade lógica (carreira + temporada)
  const existingBatch = existingLedger.annualRookieBatches.find(
    (b) => b.careerId === career.id && b.targetSeasonYear === targetSeasonYear,
  )

  if (existingBatch) {
    return {
      updatedLedger: existingLedger,
      batchRecord: existingBatch,
      newRookies: [],
      alreadyGenerated: true,
    }
  }

  // 2. Consulta de população e dimensionamento determinístico
  const population = getAvailableRookiesCount(career, state)
  const { count: requestedCount } = calculateAnnualRookieClassSize(
    career.universe_type || '22_cars',
    population.totalRookiesAvailable,
  )

  // 3. Geração determinística de novatos
  const careerSeed = career.master_seed || `CAREER_${career.id}`
  const classResult = generateRookieClass({
    careerSeed,
    seasonYear: targetSeasonYear,
    requestedCount,
    generationVersion: algorithmVersion,
  })
  const newRookies = classResult.candidates

  // 4. Incorporação via registro canônico ROOKIE-GEN-01B
  // Previne duplicações de IDs existentes caso haja recuperação parcial
  const existingIds = new Set(existingLedger.generatedRookies.map((r) => r.id))
  const uniqueRookiesToAdd = newRookies.filter((r) => !existingIds.has(r.id))

  existingLedger.generatedRookies = [...existingLedger.generatedRookies, ...uniqueRookiesToAdd]

  // Registra no rookieRegistry em memória
  registerProceduralDrivers(existingLedger.generatedRookies)

  // 5. Registro do lote anual
  const batchRecord: AnnualRookieBatchRecord = {
    careerId: career.id,
    targetSeasonYear,
    algorithmVersion,
    requestedCount,
    generatedDriverIds: newRookies.map((r) => r.id),
    completedAt: new Date().toISOString(),
    status: 'COMPLETED',
  }

  existingLedger.annualRookieBatches.push(batchRecord)

  return {
    updatedLedger: existingLedger,
    batchRecord,
    newRookies: uniqueRookiesToAdd,
    alreadyGenerated: false,
  }
}
