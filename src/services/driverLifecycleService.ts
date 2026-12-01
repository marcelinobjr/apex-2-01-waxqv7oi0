/**
 * APEX GP MANAGER 2.0 — DRIVER-LIFECYCLE-01
 * Serviço de Ciclo de Vida e Aposentadoria de Pilotos (Driver Lifecycle Service)
 *
 * Responsabilidades:
 * - Elegibilidade regulamentar para avaliação de aposentadoria (mínimo 5 temporadas completas)
 * - Probabilidade dinâmica e determinística sem idade máxima arbitrária (sem "if age >= X then retire")
 * - Estados canônicos persistentes: ACTIVE / RETIRING / RETIRED
 * - Decisão tomada exclusivamente no fechamento de temporada (integrada ao rollover canônico)
 * - RETIRING permanece ativo até o fim do ano regulamentar (sem quebra de contrato mid-season)
 * - Rollover converte RETIRING -> RETIRED, incrementa temporadas e emite vacancy flag para o mercado futuro
 * - Nenhuma contratação de IA é disparada nesta rodada
 * - Preservação estrita de saves antigos sem aposentadoria retroativa
 */

import { findCanonicalDriver, type Driver } from '@/data/game'
import { calculateDriverAgeAtDate } from '@/services/rookieQuotaService'
import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import type { SeasonRecord } from '@/services/teamManagement'

export type DriverLifecycleStatus = 'ACTIVE' | 'RETIRING' | 'RETIRED'

export interface DriverLifecycleRecord {
  driverId: string
  status: DriverLifecycleStatus
  seasonsCompleted: number
  decisionSeason?: number
  retiredAtSeason?: number
  lastProbability?: number
  lastEvaluationSeason?: number
  reasons?: string[]
  updatedAt?: string
}

export interface DriverVacancyRecord {
  vacancyId: string
  teamId: string
  seatRole: string
  vacatedByDriverId: string
  seasonYear: number
  reason: 'RETIREMENT'
  registeredAt: string
}

export interface DriverRetirementFactors {
  age: number
  seasonsCompleted: number
  standingsPosition?: number
  pointsScored?: number
  teamPosition?: number
  isExpiringContract?: boolean
  hasLongTermContract?: boolean
  morale?: number
  seasonsWeight: number
  ageWeight: number
  performanceWeight: number
  teamWeight: number
  contractWeight: number
  moraleWeight: number
  calculatedProbability: number
}

export interface DriverRetirementEligibility {
  eligible: boolean
  reasons: string[]
  seasonsCompleted: number
  currentStatus: DriverLifecycleStatus
}

export interface DriverRetirementDecision {
  driverId: string
  driverName: string
  eligible: boolean
  decidedToRetire: boolean
  previousStatus: DriverLifecycleStatus
  newStatus: DriverLifecycleStatus
  probability: number
  factors?: DriverRetirementFactors
  reasons: string[]
}

/**
 * Catálogo canônico de temporadas completas conhecidas de veteranos na abertura de 2026.
 * Pilotos novatos e procedurais iniciam sempre com 0 temporadas completas.
 */
const HISTORICAL_SEASONS_COMPLETED_2026: Record<string, number> = {
  // Veteranos icônicos
  pil_0002: 21, // Fernando Alonso
  driver_0002: 21,
  pil_0004: 19, // Rubens Barrichello
  driver_0004: 19,
  pil_0010: 13, // Valtteri Bottas
  driver_0010: 13,
  pil_0031: 8, // Pierre Gasly
  driver_0031: 8,
  pil_0036: 19, // Lewis Hamilton (pil_0036 no catálogo)
  driver_0036: 19,
  pil_0001: 6, // Alex Albon
  driver_0001: 6,
  pil_0093: 11, // Max Verstappen
  driver_0093: 11,
  pil_0078: 14, // Sergio Pérez
  driver_0078: 14,
  pil_0077: 12, // Nico Hülkenberg
  driver_0077: 12,
  pil_0083: 11, // Carlos Sainz
  driver_0083: 11,
  pil_0072: 8, // Esteban Ocon
  driver_0072: 8,
  pil_0060: 8, // Charles Leclerc
  driver_0060: 8,
  pil_0071: 7, // Lando Norris
  driver_0071: 7,
  pil_0082: 7, // George Russell
  driver_0082: 7,
  pil_0088: 9, // Lance Stroll
  driver_0088: 9,
  pil_0091: 5, // Yuki Tsunoda
  driver_0091: 5,
  pil_0094: 4, // Guanyu Zhou
  driver_0094: 4,
  pil_0076: 3, // Oscar Piastri
  driver_0076: 3,
  pil_0084: 2, // Logan Sargeant
  driver_0084: 2,
  pil_0016: 1, // Franco Colapinto
  driver_0016: 1,
  pil_0061: 1, // Liam Lawson
  driver_0061: 1,
  pil_0005: 1, // Oliver Bearman
  driver_0005: 1,
  pil_0021: 1, // Jack Doohan
  driver_0021: 1,
  pil_0003: 0, // Kimi Antonelli (Rookie 2026)
  driver_0003: 0,
  pil_0009: 0, // Gabriel Bortoleto (Rookie 2026)
  driver_0009: 0,
}

/**
 * Retorna as temporadas completas históricas de um piloto na temporada inicial de referência (padrão 2026).
 */
export function getDriverHistoricalSeasons(driverId: string, initialYear: number = 2026): number {
  if (HISTORICAL_SEASONS_COMPLETED_2026[driverId] !== undefined) {
    return HISTORICAL_SEASONS_COMPLETED_2026[driverId]
  }
  const altId = driverId.startsWith('driver_')
    ? driverId.replace('driver_', 'pil_')
    : driverId.startsWith('pil_')
      ? driverId.replace('pil_', 'driver_')
      : driverId
  if (HISTORICAL_SEASONS_COMPLETED_2026[altId] !== undefined) {
    return HISTORICAL_SEASONS_COMPLETED_2026[altId]
  }

  // Pilotos procedurais (gen_...) iniciam rigorosamente com 0 temporadas
  if (driverId.startsWith('gen_')) {
    return 0
  }

  // Para outros pilotos de categorias base do catálogo
  const canon = findCanonicalDriver(driverId)
  if (!canon?.dataNascimento) return 0
  const age = calculateDriverAgeAtDate(canon.dataNascimento, `${initialYear}-01-01`) || 20
  if (age < 23) return 0
  if (age < 26) return 1
  if (age < 28) return 2
  return Math.min(6, Math.max(0, age - 26))
}

/**
 * Função utilitária determinística (PRNG baseado em semente hash).
 * Garante que a mesma carreira + temporada + piloto resulte na mesma decisão.
 */
function deterministicRandom(seedStr: string): number {
  let hash = 0
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash << 5) - hash + seedStr.charCodeAt(i)
    hash |= 0
  }
  const normalized = (Math.abs(hash) % 10000) / 10000
  return normalized
}

/**
 * ENTREGA-04 — a carreira tem pilotos lendários?
 *
 * Lê `contracts_ledger.legendDriverIds`, gravado na criação da carreira. Existe
 * como função separada porque tanto a aposentadoria quanto a progressão anual
 * precisam da mesma resposta, e as duas recebem o CAREER_STATE — não a carreira.
 *
 * Defesa obrigatória: campo JSON do PocketBase pode chegar como string. Se
 * chegar string e eu chamar `.includes` direto, o laço percorre CARACTERES e a
 * lenda nunca é encontrada — falha silenciosa.
 */
export function isLegendDriver(
  careerState: CareerStateRecord | null | undefined,
  driverId: string,
): boolean {
  if (!careerState || !driverId) return false

  let ledger: unknown = (careerState as unknown as { contracts_ledger?: unknown })?.contracts_ledger
  if (typeof ledger === 'string') {
    try {
      ledger = JSON.parse(ledger)
    } catch {
      return false
    }
  }
  if (!ledger || typeof ledger !== 'object') return false

  let lista: unknown = (ledger as { legendDriverIds?: unknown }).legendDriverIds
  if (typeof lista === 'string') {
    try {
      lista = JSON.parse(lista)
    } catch {
      return false
    }
  }
  return Array.isArray(lista) && (lista as string[]).includes(driverId)
}

export const driverLifecycleService = {
  /**
   * Obtém o registro de ciclo de vida de um piloto dentro do estado da carreira.
   * Se o save for antigo e ainda não tiver o registro, inicializa como ACTIVE com temporadas históricas.
   * (NÃO aposenta retroativamente em save antigo - B6 / DL-10).
   */
  getDriverLifecycle(
    careerState: CareerStateRecord | null,
    driverId: string,
    initialYear: number = 2026,
  ): DriverLifecycleRecord {
    const lifecycles = careerState?.contracts_ledger?.driverLifecycles
    if (lifecycles && lifecycles[driverId]) {
      return lifecycles[driverId]
    }
    const altId = driverId.startsWith('driver_')
      ? driverId.replace('driver_', 'pil_')
      : driverId.startsWith('pil_')
        ? driverId.replace('pil_', 'driver_')
        : driverId
    if (lifecycles && lifecycles[altId]) {
      return lifecycles[altId]
    }

    // Inicialização segura com preservação de veteranos (DL-10)
    const baseSeasons = getDriverHistoricalSeasons(driverId, initialYear)
    return {
      driverId,
      status: 'ACTIVE',
      seasonsCompleted: baseSeasons,
      reasons: ['Inicializado no domínio como piloto ativo'],
      updatedAt: new Date().toISOString(),
    }
  },

  /**
   * B1 & B3: Avalia se o piloto é elegível para avaliação de aposentadoria.
   * Regras estritas:
   * 1. Pelo menos 5 temporadas completas EFETIVAMENTE disputadas (B1).
   * 2. Piloto atualmente ativo (B3).
   * 3. Piloto não já em status RETIRING ou RETIRED (B3).
   */
  isDriverEligibleForRetirement(params: {
    driverId: string
    careerState: CareerStateRecord | null
    isSeasonClosure?: boolean
    referenceYear?: number
  }): DriverRetirementEligibility {
    const { driverId, careerState, isSeasonClosure = true, referenceYear = 2026 } = params
    const reasons: string[] = []
    const lifecycle = this.getDriverLifecycle(careerState, driverId, referenceYear)

    if (!isSeasonClosure) {
      reasons.push(
        'Avaliação de aposentadoria permitida exclusivamente no fechamento de temporada (B8).',
      )
      return {
        eligible: false,
        reasons,
        seasonsCompleted: lifecycle.seasonsCompleted,
        currentStatus: lifecycle.status,
      }
    }

    if (lifecycle.status === 'RETIRED') {
      reasons.push('Piloto já se encontra aposentado (RETIRED).')
      return {
        eligible: false,
        reasons,
        seasonsCompleted: lifecycle.seasonsCompleted,
        currentStatus: lifecycle.status,
      }
    }

    // ENTREGA-04 — LENDAS NÃO SE APOSENTAM AUTOMATICAMENTE
    // ---------------------------------------------------
    // Decisão do proprietário: lenda habilitada não se aposenta sozinha nem
    // perde atributo só por causa da idade. A trava é AQUI, na elegibilidade —
    // antes de qualquer sorteio — para que nenhum caminho de fechamento de
    // temporada consiga colocá-la em RETIRING.
    //
    // FONTE: `careerState.contracts_ledger.legendDriverIds`, gravado na criação
    // da carreira. Leio do ESTADO porque esta função recebe o estado, não a
    // carreira — usar um cache global seria frágil e sobreviveria a trocas de
    // carreira dentro da mesma sessão.
    //
    // Carreira criada antes desta entrega não tem o campo: cai no histórico.
    if (isLegendDriver(careerState, driverId)) {
      reasons.push(
        'Piloto lendário desta carreira: não se aposenta automaticamente e mantém os atributos por decisão do regulamento (ENTREGA-04).',
      )
      return {
        eligible: false,
        reasons,
        seasonsCompleted: lifecycle.seasonsCompleted,
        currentStatus: lifecycle.status,
      }
    }

    if (lifecycle.status === 'RETIRING') {
      reasons.push('Piloto já tomou a decisão de aposentadoria e está em transição (RETIRING).')
      return {
        eligible: false,
        reasons,
        seasonsCompleted: lifecycle.seasonsCompleted,
        currentStatus: lifecycle.status,
      }
    }

    // B1: Regra obrigatória das 5 temporadas completas
    if (lifecycle.seasonsCompleted < 5) {
      reasons.push(
        `Piloto possui ${lifecycle.seasonsCompleted} temporadas completas (mínimo regulamentar obrigatório: 5 temporadas).`,
      )
      return {
        eligible: false,
        reasons,
        seasonsCompleted: lifecycle.seasonsCompleted,
        currentStatus: lifecycle.status,
      }
    }

    return {
      eligible: true,
      reasons: ['Piloto elegível para avaliação de aposentadoria no fechamento de temporada.'],
      seasonsCompleted: lifecycle.seasonsCompleted,
      currentStatus: lifecycle.status,
    }
  },

  /**
   * B4 & B5: Calcula a probabilidade de aposentadoria de forma ponderada e calibrada.
   * NÃO cria `if age >= X then retire` (B2 / DL-03).
   * Probabilidade capped em no máximo 0.75 (75%), garantindo que veteranos sempre possam continuar ativos (DL-04).
   */
  calculateRetirementProbability(params: {
    driverId: string
    seasonsCompleted: number
    referenceDate?: string
    standingsPosition?: number
    pointsScored?: number
    teamPosition?: number
    isExpiringContract?: boolean
    hasLongTermContract?: boolean
    morale?: number
  }): { probability: number; factors: DriverRetirementFactors } {
    const {
      driverId,
      seasonsCompleted,
      referenceDate = '2026-11-30T00:00:00.000Z',
      standingsPosition,
      pointsScored = 0,
      teamPosition,
      isExpiringContract = false,
      hasLongTermContract = false,
      morale = 75,
    } = params

    // Se não atingiu 5 temporadas, probabilidade absoluta é 0.0 (B1)
    if (seasonsCompleted < 5) {
      return {
        probability: 0,
        factors: {
          age: 20,
          seasonsCompleted,
          seasonsWeight: 0,
          ageWeight: 0,
          performanceWeight: 0,
          teamWeight: 0,
          contractWeight: 0,
          moraleWeight: 0,
          calculatedProbability: 0,
        },
      }
    }

    const canon = findCanonicalDriver(driverId)
    const age = canon?.dataNascimento
      ? calculateDriverAgeAtDate(canon.dataNascimento, referenceDate) || 28
      : 28

    // 1. Fator de Temporadas (curva gradual: 5 temporadas = 0.01; 10 = 0.05; 15 = 0.12; 20+ = 0.22)
    let seasonsWeight = 0.01
    if (seasonsCompleted >= 20) {
      seasonsWeight = 0.22
    } else if (seasonsCompleted >= 15) {
      seasonsWeight = 0.12 + (seasonsCompleted - 15) * 0.02
    } else if (seasonsCompleted >= 10) {
      seasonsWeight = 0.05 + (seasonsCompleted - 10) * 0.014
    } else if (seasonsCompleted > 5) {
      seasonsWeight = 0.01 + (seasonsCompleted - 5) * 0.008
    }

    // 2. Fator de Idade (gradual sem teto proibitivo)
    let ageWeight = 0
    if (age >= 42) {
      ageWeight = Math.min(0.28, 0.16 + (age - 41) * 0.025)
    } else if (age >= 38) {
      ageWeight = 0.1 + (age - 37) * 0.015
    } else if (age >= 35) {
      ageWeight = 0.04 + (age - 34) * 0.015
    } else if (age >= 32) {
      ageWeight = 0.01 + (age - 31) * 0.01
    }

    // 3. Fator de Desempenho Recente
    let performanceWeight = 0
    if (standingsPosition !== undefined) {
      if (standingsPosition <= 3) {
        performanceWeight = -0.08 // No topo, piloto quer continuar disputando títulos
      } else if (standingsPosition <= 8) {
        performanceWeight = -0.03
      } else if (standingsPosition >= 18 || pointsScored === 0) {
        performanceWeight = 0.07 // Queda acentuada de rendimento aumenta probabilidade
      }
    }

    // 4. Competitividade da Equipe
    let teamWeight = 0
    if (teamPosition !== undefined) {
      if (teamPosition <= 3) {
        teamWeight = -0.05 // Carro competitivo segura o piloto
      } else if (teamPosition >= 9) {
        teamWeight = 0.05 // Equipe de fundo acelera aposentadoria
      }
    }

    // 5. Status Contratual
    let contractWeight = 0
    if (isExpiringContract) {
      contractWeight = 0.04
    } else if (hasLongTermContract) {
      contractWeight = -0.07
    }

    // 6. Moral / Satisfação (se existente)
    let moraleWeight = 0
    if (morale >= 85) {
      moraleWeight = -0.03
    } else if (morale <= 35) {
      moraleWeight = 0.05
    }

    const raw =
      seasonsWeight + ageWeight + performanceWeight + teamWeight + contractWeight + moraleWeight
    // Limites de segurança: mínimo 0.01 para piloto elegível, máximo absoluto 0.75 (nunca 1.0)
    const calculatedProbability = Math.max(0.01, Math.min(0.75, Math.round(raw * 1000) / 1000))

    return {
      probability: calculatedProbability,
      factors: {
        age,
        seasonsCompleted,
        standingsPosition,
        pointsScored,
        teamPosition,
        isExpiringContract,
        hasLongTermContract,
        morale,
        seasonsWeight,
        ageWeight,
        performanceWeight,
        teamWeight,
        contractWeight,
        moraleWeight,
        calculatedProbability,
      },
    }
  },

  /**
   * Avalia a decisão de aposentadoria de um único piloto no fechamento de temporada.
   * Não altera contrato no meio do ano (B10 / DL-11).
   * Se decidir aposentar, o status vira RETIRING (B9).
   */
  evaluateDriverRetirement(params: {
    driverId: string
    career: CareerRecord
    season: SeasonRecord
    careerState: CareerStateRecord | null
    isSeasonClosure?: boolean
    deterministicRoll?: number
  }): DriverRetirementDecision {
    const {
      driverId,
      career,
      season,
      careerState,
      isSeasonClosure = true,
      deterministicRoll,
    } = params
    const canon = findCanonicalDriver(driverId)
    const driverName = canon?.nome || `Piloto ${driverId}`

    const eligibility = this.isDriverEligibleForRetirement({
      driverId,
      careerState,
      isSeasonClosure,
      referenceYear: season.year,
    })

    if (!eligibility.eligible) {
      return {
        driverId,
        driverName,
        eligible: false,
        decidedToRetire: false,
        previousStatus: eligibility.currentStatus,
        newStatus: eligibility.currentStatus,
        probability: 0,
        reasons: eligibility.reasons,
      }
    }

    // Obter dados desportivos da temporada
    const standing = season.drivers_standings?.find(
      (ds) =>
        ds.driverId === driverId ||
        ds.driverId.replace('driver_', 'pil_') === driverId.replace('driver_', 'pil_'),
    )
    const standingPos = standing ? season.drivers_standings.indexOf(standing) + 1 : undefined
    const pointsScored = standing?.points || 0

    const teamStanding = standing
      ? season.constructors_standings?.find((cs) => cs.teamId === standing.teamId)
      : undefined
    const teamPos = teamStanding
      ? season.constructors_standings.indexOf(teamStanding) + 1
      : undefined

    const { probability, factors } = this.calculateRetirementProbability({
      driverId,
      seasonsCompleted: eligibility.seasonsCompleted,
      referenceDate: `${season.year}-11-30T00:00:00.000Z`,
      standingsPosition: standingPos,
      pointsScored,
      teamPosition: teamPos,
    })

    // Semente determinística única por carreira + piloto + temporada (DL-09)
    const seed = `${career.id}_${driverId}_${season.year}`
    const roll = deterministicRoll !== undefined ? deterministicRoll : deterministicRandom(seed)

    const decidedToRetire = roll < probability
    const newStatus: DriverLifecycleStatus = decidedToRetire ? 'RETIRING' : 'ACTIVE'

    const reasons: string[] = []
    if (decidedToRetire) {
      reasons.push(
        `Piloto ${driverName} decidiu encerrar a carreira ao término da temporada ${season.year} (probabilidade calculada: ${(
          probability * 100
        ).toFixed(
          1,
        )}%, sorteio determinístico: ${(roll * 100).toFixed(1)}%). Status definido como RETIRING.`,
      )
    } else {
      reasons.push(
        `Piloto ${driverName} optou por continuar em atividade (probabilidade de aposentadoria: ${(
          probability * 100
        ).toFixed(
          1,
        )}%, sorteio determinístico: ${(roll * 100).toFixed(1)}%). Status mantido como ACTIVE.`,
      )
    }

    return {
      driverId,
      driverName,
      eligible: true,
      decidedToRetire,
      previousStatus: eligibility.currentStatus,
      newStatus,
      probability,
      factors,
      reasons,
    }
  },

  /**
   * B8 & DL-05: Avalia aposentadorias de TODOS os pilotos da carreira no FECHAMENTO da temporada.
   * Executa exatamente uma vez por temporada encerrada (DL-09).
   */
  async evaluateSeasonRetirements(params: {
    career: CareerRecord
    season: SeasonRecord
    careerState: CareerStateRecord
    isSeasonClosure?: boolean
  }): Promise<{
    updatedState: CareerStateRecord
    decisions: DriverRetirementDecision[]
    alreadyEvaluated: boolean
  }> {
    const { career, season, careerState, isSeasonClosure = true } = params
    const updatedState = structuredClone(careerState)
    if (!updatedState.contracts_ledger) {
      updatedState.contracts_ledger = {} as ContractsLedger
    }
    if (!updatedState.contracts_ledger.driverLifecycles) {
      updatedState.contracts_ledger.driverLifecycles = {}
    }

    const lifecycles = updatedState.contracts_ledger.driverLifecycles
    const decisions: DriverRetirementDecision[] = []

    // Coleta todos os pilotos do grid congelado e dos contratos vigentes
    const driverIdsToEvaluate = new Set<string>()
    if (career.teams_config_frozen) {
      for (const tc of career.teams_config_frozen) {
        if (tc.driver1Id) driverIdsToEvaluate.add(tc.driver1Id)
        if (tc.driver2Id) driverIdsToEvaluate.add(tc.driver2Id)
      }
    }
    if (season.drivers_standings) {
      for (const ds of season.drivers_standings) {
        if (ds.driverId) driverIdsToEvaluate.add(ds.driverId)
      }
    }

    let alreadyEvaluatedAll = true

    for (const driverId of driverIdsToEvaluate) {
      const current = this.getDriverLifecycle(updatedState, driverId, season.year)
      // Se já avaliado nesta temporada, não duplica a decisão (DL-09)
      if (current.lastEvaluationSeason === season.year) {
        continue
      }
      alreadyEvaluatedAll = false

      const decision = this.evaluateDriverRetirement({
        driverId,
        career,
        season,
        careerState: updatedState,
        isSeasonClosure,
      })
      decisions.push(decision)

      lifecycles[driverId] = {
        driverId,
        status: decision.newStatus,
        seasonsCompleted: current.seasonsCompleted,
        decisionSeason: decision.decidedToRetire ? season.year : current.decisionSeason,
        lastProbability: decision.probability,
        lastEvaluationSeason: season.year,
        reasons: decision.reasons,
        updatedAt: new Date().toISOString(),
      }
    }

    return {
      updatedState,
      decisions,
      alreadyEvaluated: alreadyEvaluatedAll && decisions.length === 0,
    }
  },

  /**
   * B9, B11, DL-07, DL-12: Rollover canônico de fim de ano (integrado a closeAndTransitionSeason).
   * 1. Converte pilotos com status RETIRING em RETIRED.
   * 2. Incrementa temporadas completas (+1) para pilotos ativos que disputaram o ano.
   * 3. Registra vaga aberta (driverVacancies) para equipes com aposentadoria sem disparar contratação IA (B11 / DL-12).
   */
  async processRolloverRetirements(params: {
    career: CareerRecord
    targetYear: number
    careerState: CareerStateRecord
    season?: SeasonRecord
  }): Promise<{
    updatedState: CareerStateRecord
    newlyRetiredCount: number
    vacanciesCreated: DriverVacancyRecord[]
    hasChanges: boolean
  }> {
    const { career, targetYear, careerState, season } = params
    const updatedState = structuredClone(careerState)
    if (!updatedState.contracts_ledger) {
      updatedState.contracts_ledger = {} as ContractsLedger
    }
    if (!updatedState.contracts_ledger.driverLifecycles) {
      updatedState.contracts_ledger.driverLifecycles = {}
    }
    if (!updatedState.contracts_ledger.driverVacancies) {
      updatedState.contracts_ledger.driverVacancies = []
    }

    const lifecycles = updatedState.contracts_ledger.driverLifecycles
    const vacancies = updatedState.contracts_ledger.driverVacancies
    const previousYear = targetYear - 1
    let newlyRetiredCount = 0
    let hasChanges = false
    const newVacancies: DriverVacancyRecord[] = []

    // 1. Pilotos participantes no ano anterior (para incremento de temporadas)
    const driversWhoCompeted = new Set<string>()
    if (season?.drivers_standings) {
      season.drivers_standings.forEach((ds) => driversWhoCompeted.add(ds.driverId))
    } else if (career.teams_config_frozen) {
      career.teams_config_frozen.forEach((tc) => {
        if (tc.driver1Id) driversWhoCompeted.add(tc.driver1Id)
        if (tc.driver2Id) driversWhoCompeted.add(tc.driver2Id)
      })
    }

    // 2. Incrementar temporadas de pilotos que competiram
    for (const dId of driversWhoCompeted) {
      const lc = this.getDriverLifecycle(updatedState, dId, previousYear)
      // Se não foi aposentado no ano anterior, adiciona +1 temporada completa
      if (lc.status !== 'RETIRED') {
        const incremented = lc.seasonsCompleted + 1
        lifecycles[dId] = {
          ...lc,
          seasonsCompleted: incremented,
          updatedAt: new Date().toISOString(),
        }
        hasChanges = true
      }
    }

    // 3. Processar RETIRING -> RETIRED (DL-07)
    for (const dId of Object.keys(lifecycles)) {
      const lc = lifecycles[dId]
      if (lc.status === 'RETIRING') {
        lc.status = 'RETIRED'
        lc.retiredAtSeason = targetYear
        lc.updatedAt = new Date().toISOString()
        lc.reasons = [
          ...(lc.reasons || []),
          `Aposentadoria consumada na virada para ${targetYear}.`,
        ]
        newlyRetiredCount++
        hasChanges = true

        // Localizar vaga deixada na equipe
        const teamConfig = career.teams_config_frozen?.find(
          (tc) =>
            tc.driver1Id === dId ||
            tc.driver2Id === dId ||
            tc.driver1Id?.replace('driver_', 'pil_') === dId.replace('driver_', 'pil_') ||
            tc.driver2Id?.replace('driver_', 'pil_') === dId.replace('driver_', 'pil_'),
        )

        if (teamConfig) {
          const role =
            teamConfig.driver1Id === dId ||
            teamConfig.driver1Id?.replace('driver_', 'pil_') === dId.replace('driver_', 'pil_')
              ? 'PRIMARY_1'
              : 'PRIMARY_2'

          const vacancyId = `VACANCY_${career.id}_${teamConfig.teamId}_${role}_${targetYear}`
          const exists = vacancies.some((v) => v.vacancyId === vacancyId)
          if (!exists) {
            const vacancy: DriverVacancyRecord = {
              vacancyId,
              teamId: teamConfig.teamId,
              seatRole: role,
              vacatedByDriverId: dId,
              seasonYear: targetYear,
              reason: 'RETIREMENT',
              registeredAt: new Date().toISOString(),
            }
            vacancies.push(vacancy)
            newVacancies.push(vacancy)
          }
        }
      }
    }

    return {
      updatedState,
      newlyRetiredCount,
      vacanciesCreated: newVacancies,
      hasChanges,
    }
  },

  /**
   * Verifica se o piloto está ativo no momento (ACTIVE ou RETIRING continuam autorizados a correr no ano corrente).
   * Somente RETIRED impede de correr (DL-06).
   */
  isDriverActive(careerState: CareerStateRecord | null, driverId: string): boolean {
    const lc = this.getDriverLifecycle(careerState, driverId)
    return lc.status !== 'RETIRED'
  },
}
