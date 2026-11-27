/**
 * src/services/feederSeriesService.ts
 * APEX GP Manager 2.0 — CATEGORIAS-BASE-01
 * Serviço canônico para simulação, histórico, evolução e promoções das Categorias de Base (F3 e F2).
 *
 * Princípios fundamentais:
 * 1. Simulação anual agregada, determinística via seed da carreira e da temporada.
 * 2. Idempotência estrita por temporada via recibo canônico `FEEDER_SEASON_PROCESSED_{careerId}_{season}`.
 * 3. Identidade única canônica: mesmo driverId progride F3 -> F2 -> Graduado/Mercado.
 * 4. Grid preenchido prioritariamente com jovens do universo (rookies persistidos, academy drivers elegíveis).
 *    Complementado se necessário via rookieGenerationService determinístico já homologado.
 * 5. Standings totalmente isolados da F1.
 * 6. Desenvolvimento com retornos decrescentes (diminishing returns) e teto regulamentar (99).
 * 7. F2 Graduados alimentam o Radar e o pool de mercado da IA (IA-MARKET-01).
 */

import { Driver, drivers, findCanonicalDriver } from '@/data/game'
import { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import { FEEDER_SERIES_CONFIG, FeederTier, FeederDriverStatus } from '@/config/feederSeriesConfig'
import { rookieGenerationService } from '@/services/rookieGenerationService'
import { registerProceduralDrivers, getRegisteredProceduralDriver } from '@/services/rookieRegistry'
import { resolveDriverTeamStatus } from '@/services/lineupResolver'
import pb from '@/lib/pocketbase/client'

// Tipos de dados canônicos do Feeder Series
export interface FeederStandingItem {
  position: number
  driverId: string
  driverName: string
  points: number
  wins: number
  podiums: number
  racesCount: number
  seasonYear: number
  tier: FeederTier
  previousOvr: number
  currentOvr: number
  promotedTo?: FeederDriverStatus
}

export interface FeederRoundResultEntry {
  position: number
  driverId: string
  driverName: string
  points: number
  performanceScore: number
  isWin: boolean
  isPodium: boolean
  roundNumber: number
}

export interface FeederRoundResult {
  tier: FeederTier
  roundNumber: number
  f1RoundNumber: number
  seasonYear: number
  results: FeederRoundResultEntry[]
  winnerDriverId: string
  winnerDriverName: string
}

export interface FeederDriverHistoryRecord {
  seasonYear: number
  tier: FeederTier
  position: number
  points: number
  wins: number
  podiums: number
  ovrStart: number
  ovrEnd: number
  promotedTo?: FeederDriverStatus
}

export interface FeederDriverRegistryItem {
  driverId: string
  driverName: string
  currentTier: FeederDriverStatus
  seasonsInCurrentTier: number
  entrySeasonYear: number
  history: FeederDriverHistoryRecord[]
}

export interface FeederSeriesState {
  currentSeasonYear: number
  tiers: {
    F3: {
      gridDriverIds: string[]
      standings: FeederStandingItem[]
      currentRound: number
      totalRounds: number
      roundResults: FeederRoundResult[]
      isCompleted: boolean
    }
    F2: {
      gridDriverIds: string[]
      standings: FeederStandingItem[]
      currentRound: number
      totalRounds: number
      roundResults: FeederRoundResult[]
      isCompleted: boolean
    }
  }
  champions: {
    [seasonYear: number]: {
      F3?: { driverId: string; driverName: string; points: number }
      F2?: { driverId: string; driverName: string; points: number }
    }
  }
  historyByDriver: Record<string, FeederDriverHistoryRecord[]>
  driversRegistry: Record<string, FeederDriverRegistryItem>
  graduatedDriverIds: string[]
  processedSeasons: number[]
  processedRounds?: string[] // Lista de chaves de rodadas processadas no formato {season}_{tier}_{round}
}

export interface ProcessFeederSeasonResult {
  careerId: string
  seasonYear: number
  alreadyProcessed: boolean
  f3Standings: FeederStandingItem[]
  f2Standings: FeederStandingItem[]
  f3Champion?: { driverId: string; driverName: string; points: number }
  f2Champion?: { driverId: string; driverName: string; points: number }
  promotionsF3ToF2: string[]
  graduationsF2: string[]
  developedDriversCount: number
  updatedFeederState: FeederSeriesState
  updatedCareerState: CareerStateRecord
}

// Pseudo-RNG determinístico baseado em semente (LCG simples de 32-bit)
function createSeededRng(seedStr: string) {
  let hash = 0
  for (let i = 0; i < seedStr.length; i++) {
    hash = (Math.imul(31, hash) + seedStr.charCodeAt(i)) | 0
  }
  let s = (hash ^ 0xabcdef) >>> 0
  return function next(): number {
    s = (Math.imul(1664525, s) + 1013904223) | 0
    return (s >>> 0) / 4294967296
  }
}

/**
 * Utilitário para resolver a idade de um piloto em um determinado ano.
 */
function resolveDriverAge(driver: Driver, year: number): number {
  if (!driver.dataNascimento) return 19
  const parts = driver.dataNascimento.split('-').map(Number)
  if (parts.length < 3 || isNaN(parts[0])) return 19
  const age = year - parts[0]
  return age > 0 ? age : 19
}

/**
 * Obtém o potencial máximo de um piloto (ou fallback para o próprio OVR + 5).
 */
function resolveDriverPotential(driver: Driver): number {
  if (driver.atributos?.potentialMax) {
    return driver.atributos.potentialMax
  }
  if ((driver as any).potencial) {
    return (driver as any).potencial
  }
  return Math.min(FEEDER_SERIES_CONFIG.maxAttributeCap, driver.overall + 5)
}

/**
 * Resolve o objeto Driver canônico (de memória, registry ou catálogo estático).
 */
function resolveAnyDriver(driverId: string, careerState?: CareerStateRecord | null): Driver | null {
  const canon = findCanonicalDriver(driverId)
  if (canon) return canon
  const proc = getRegisteredProceduralDriver(driverId)
  if (proc) return proc
  if (careerState?.contracts_ledger?.generatedRookies) {
    const found = careerState.contracts_ledger.generatedRookies.find((r) => r.id === driverId)
    if (found) return found as Driver
  }
  return null
}

export const feederSeriesService = {
  /**
   * Inicializa o estado de Feeder Series em um save legado ou novo de forma resiliente.
   * Não inventa histórico de temporadas passadas nem reescreve o passado.
   */
  /**
   * Verifica de forma determinística e canônica se um piloto é titular ativo na F1.
   * Utiliza lineupResolver + contracts_ledger + teams_config_frozen (NUNCA catálogo estático).
   */
  isF1RaceSeatDriver(
    driverId: string,
    career: CareerRecord,
    careerState: CareerStateRecord | null,
  ): boolean {
    const status = resolveDriverTeamStatus(driverId, career, null, careerState)
    return status.isContracted && (status.role === 'PRIMARY_1' || status.role === 'PRIMARY_2')
  },

  /**
   * Inicializa o estado de Feeder Series em um save legado ou novo de forma resiliente.
   * Não inventa histórico de temporadas passadas nem reescreve o passado.
   */
  ensureFeederStateInitialized(
    career: CareerRecord,
    careerState: CareerStateRecord,
    currentSeasonYear: number,
  ): FeederSeriesState {
    const existing = careerState.contracts_ledger?.feederState
    const f3Cfg = FEEDER_SERIES_CONFIG.tiers.F3
    const f2Cfg = FEEDER_SERIES_CONFIG.tiers.F2

    if (existing) {
      // Garantir integridade de campos em saves legados
      return {
        currentSeasonYear: existing.currentSeasonYear || currentSeasonYear,
        tiers: {
          F3: {
            gridDriverIds: existing.tiers?.F3?.gridDriverIds || [],
            standings: existing.tiers?.F3?.standings || [],
            currentRound: existing.tiers?.F3?.currentRound || 0,
            totalRounds: existing.tiers?.F3?.totalRounds || f3Cfg.roundsCount,
            roundResults: existing.tiers?.F3?.roundResults || [],
            isCompleted: existing.tiers?.F3?.isCompleted || false,
          },
          F2: {
            gridDriverIds: existing.tiers?.F2?.gridDriverIds || [],
            standings: existing.tiers?.F2?.standings || [],
            currentRound: existing.tiers?.F2?.currentRound || 0,
            totalRounds: existing.tiers?.F2?.totalRounds || f2Cfg.roundsCount,
            roundResults: existing.tiers?.F2?.roundResults || [],
            isCompleted: existing.tiers?.F2?.isCompleted || false,
          },
        },
        champions: existing.champions || {},
        historyByDriver: existing.historyByDriver || {},
        driversRegistry: existing.driversRegistry || {},
        graduatedDriverIds: existing.graduatedDriverIds || [],
        processedSeasons: existing.processedSeasons || [],
        processedRounds: existing.processedRounds || [],
      }
    }

    // Inicialização virgem para save novo ou legado
    const virginState: FeederSeriesState = {
      currentSeasonYear,
      tiers: {
        F3: {
          gridDriverIds: [],
          standings: [],
          currentRound: 0,
          totalRounds: f3Cfg.roundsCount,
          roundResults: [],
          isCompleted: false,
        },
        F2: {
          gridDriverIds: [],
          standings: [],
          currentRound: 0,
          totalRounds: f2Cfg.roundsCount,
          roundResults: [],
          isCompleted: false,
        },
      },
      champions: {},
      historyByDriver: {},
      driversRegistry: {},
      graduatedDriverIds: [],
      processedSeasons: [],
      processedRounds: [],
    }

    return virginState
  },

  /**
   * FEEDER-INIT-01: Inicialização imediata e idempotente dos campeonatos de base (F3 e F2)
   * Garante:
   * 1. Existência imediata de 20 pilotos em F3 e 20 pilotos em F2.
   * 2. Standings iniciais com 0 pontos para todos os 40 pilotos mesmo na Rodada 0.
   * 3. Recibo de inicialização: `FEEDER_SEASON_INITIALIZED_{careerId}_{season}`.
   * 4. Persistência no save atual sem exigir nova carreira ou avanço de GP.
   */
  async ensureFeederSeasonInitialized(params: {
    career: CareerRecord
    careerState: CareerStateRecord
    seasonYear: number
    adapter?: {
      findReceiptByIdempotencyKey?: (key: string) => Promise<any>
      createReceipt?: (receipt: any) => Promise<any>
      updateCareerState?: (id: string, changes: Partial<CareerStateRecord>) => Promise<any>
      getCareerState?: (id: string) => Promise<CareerStateRecord | null>
    }
  }): Promise<{
    updatedFeederState: FeederSeriesState
    updatedCareerState: CareerStateRecord
    receiptCreated: boolean
  }> {
    const { career, careerState, seasonYear, adapter } = params
    const idempotencyKey = `FEEDER_SEASON_INITIALIZED_${career.id}_${seasonYear}`

    let existingReceipt: any = null
    if (adapter?.findReceiptByIdempotencyKey) {
      existingReceipt = await adapter.findReceiptByIdempotencyKey(idempotencyKey)
    } else {
      try {
        const recs = await pb.collection('career_receipts').getFullList({
          filter: `career_id = "${career.id}" && idempotency_key = "${idempotencyKey}"`,
        })
        existingReceipt = recs[0] || null
      } catch {
        existingReceipt = null
      }
    }

    const currentFeeder = this.ensureFeederStateInitialized(career, careerState, seasonYear)
    const f3GridCount = currentFeeder.tiers?.F3?.gridDriverIds?.length || 0
    const f2GridCount = currentFeeder.tiers?.F2?.gridDriverIds?.length || 0
    const f3StandingsCount = currentFeeder.tiers?.F3?.standings?.length || 0
    const f2StandingsCount = currentFeeder.tiers?.F2?.standings?.length || 0

    const isAlreadyFullyMaterialized =
      Boolean(existingReceipt && existingReceipt.status === 'EXECUTED') &&
      f3GridCount === FEEDER_SERIES_CONFIG.tiers.F3.gridSize &&
      f2GridCount === FEEDER_SERIES_CONFIG.tiers.F2.gridSize &&
      f3StandingsCount === FEEDER_SERIES_CONFIG.tiers.F3.gridSize &&
      f2StandingsCount === FEEDER_SERIES_CONFIG.tiers.F2.gridSize

    if (isAlreadyFullyMaterialized) {
      return {
        updatedFeederState: currentFeeder,
        updatedCareerState: careerState,
        receiptCreated: false,
      }
    }

    // Materializa e estabiliza os grids
    const established = this.ensureTierGridsEstablished({
      career,
      careerState,
      feederState: currentFeeder,
      seasonYear,
    })

    const workingFeeder = established.updatedFeederState
    let workingCareer = established.updatedCareerState

    // Garante standings iniciais mesmo com 0 rodadas disputadas
    if (!workingFeeder.tiers.F3.standings || workingFeeder.tiers.F3.standings.length === 0) {
      workingFeeder.tiers.F3.standings = this.calculateStandingsFromRoundResults({
        tier: 'F3',
        gridDriverIds: workingFeeder.tiers.F3.gridDriverIds,
        roundResults: workingFeeder.tiers.F3.roundResults || [],
        seasonYear,
        careerState: workingCareer,
      })
    }

    if (!workingFeeder.tiers.F2.standings || workingFeeder.tiers.F2.standings.length === 0) {
      workingFeeder.tiers.F2.standings = this.calculateStandingsFromRoundResults({
        tier: 'F2',
        gridDriverIds: workingFeeder.tiers.F2.gridDriverIds,
        roundResults: workingFeeder.tiers.F2.roundResults || [],
        seasonYear,
        careerState: workingCareer,
      })
    }

    if (!workingCareer.contracts_ledger) {
      workingCareer.contracts_ledger = {} as ContractsLedger
    }
    workingCareer.contracts_ledger.feederState = workingFeeder

    // Persiste atualização no CareerState se houver ID
    if (adapter?.updateCareerState && workingCareer.id) {
      await adapter.updateCareerState(workingCareer.id, {
        contracts_ledger: workingCareer.contracts_ledger,
      })
    } else if (workingCareer.id && !workingCareer.id.startsWith('temp_')) {
      try {
        await pb.collection('career_state').update(workingCareer.id, {
          contracts_ledger: workingCareer.contracts_ledger,
        })
      } catch {
        try {
          await pb.collection('career_states').update(workingCareer.id, {
            contracts_ledger: workingCareer.contracts_ledger,
          })
        } catch {
          /* ignore */
        }
      }
    }

    // Cria recibo canônico de inicialização de temporada feeder
    let receiptCreated = false
    if (!existingReceipt) {
      const receiptData = {
        career_id: career.id,
        user_id: pb.authStore.record?.id || career.user_id || 'system_ai',
        action_type: 'FEEDER_SEASON_INITIALIZED',
        idempotency_key: idempotencyKey,
        payload: {
          careerId: career.id,
          seasonYear,
          f3GridSize: workingFeeder.tiers.F3.gridDriverIds.length,
          f2GridSize: workingFeeder.tiers.F2.gridDriverIds.length,
          initializedAt: new Date().toISOString(),
        },
        status: 'EXECUTED',
      }

      if (adapter?.createReceipt) {
        await adapter.createReceipt(receiptData)
        receiptCreated = true
      } else {
        try {
          await pb.collection('career_receipts').create(receiptData)
          receiptCreated = true
        } catch {
          /* fallback */
        }
      }
    }

    return {
      updatedFeederState: workingFeeder,
      updatedCareerState: workingCareer,
      receiptCreated,
    }
  },

  /**
   * Constrói e estabiliza os grids de F3 e F2 para a temporada informada.
   * - Prioriza pilotos já no grid ou promovidos de F3 para F2.
   * - Adiciona pilotos elegíveis procedurais (generatedRookies) e prospects da Academy.
   * - Se faltar, gera prospects através do rookieGenerationService canônico.
   * - PERSISTE o grid determinístico para que reloads usem exatamente os mesmos IDs.
   */
  ensureTierGridsEstablished(params: {
    career: CareerRecord
    careerState: CareerStateRecord
    feederState: FeederSeriesState
    seasonYear: number
  }): {
    updatedFeederState: FeederSeriesState
    updatedCareerState: CareerStateRecord
    newGeneratedRookies: Driver[]
  } {
    const { career, careerState, feederState, seasonYear } = params
    const workingFeederState = structuredClone(feederState)
    const workingCareerState = structuredClone(careerState)
    if (!workingCareerState.contracts_ledger) {
      workingCareerState.contracts_ledger = {} as ContractsLedger
    }
    if (!workingCareerState.contracts_ledger.generatedRookies) {
      workingCareerState.contracts_ledger.generatedRookies = []
    }

    const masterSeed = career.master_seed || `CAREER_${career.id}`
    const newlyCreatedRookies: Driver[] = []

    // Conjunto de pilotos bloqueados: EXCLUIR TITULAR F1 (PRIMARY_1 ou PRIMARY_2 via lineupResolver)
    // Reservas e Academy drivers permanecem ELEGÍVEIS se permitidos por idade e lifecycle!
    // Conjunto de pilotos aposentados (RETIRED)
    const cl = workingCareerState.contracts_ledger
    const retiredDriverIds = new Set<string>()
    if (cl.driverLifecycles) {
      for (const [id, rec] of Object.entries(cl.driverLifecycles)) {
        if (rec.status === 'RETIRED') {
          retiredDriverIds.add(id)
        }
      }
    }

    const isBlockedFromFeeder = (driverId: string): boolean => {
      if (retiredDriverIds.has(driverId)) return true
      return this.isF1RaceSeatDriver(driverId, career, workingCareerState)
    }

    // 1. Validar ou Preencher Grid de F2
    const f2Cfg = FEEDER_SERIES_CONFIG.tiers.F2
    let f2Grid = workingFeederState.tiers.F2.gridDriverIds.filter((id) => {
      // Excluir aposentados e titulares da F1
      if (isBlockedFromFeeder(id)) return false
      const drv = resolveAnyDriver(id, workingCareerState)
      if (!drv) return false
      const age = resolveDriverAge(drv, seasonYear)
      return age <= f2Cfg.ageRange.max
    })

    // 2. Validar ou Preencher Grid de F3
    const f3Cfg = FEEDER_SERIES_CONFIG.tiers.F3
    let f3Grid = workingFeederState.tiers.F3.gridDriverIds.filter((id) => {
      if (isBlockedFromFeeder(id) || f2Grid.includes(id)) return false
      const drv = resolveAnyDriver(id, workingCareerState)
      if (!drv) return false
      const age = resolveDriverAge(drv, seasonYear)
      return age <= f3Cfg.ageRange.max
    })

    // Pool de candidatos elegíveis já existentes
    const existingCandidates: Driver[] = []
    // Rookies procedurais da carreira
    for (const r of workingCareerState.contracts_ledger.generatedRookies) {
      existingCandidates.push(r as Driver)
    }
    // Catálogo geral de pilotos jovens (idade compatível, não titulares nem aposentados)
    for (const d of drivers) {
      if (!existingCandidates.some((c) => c.id === d.id) && !isBlockedFromFeeder(d.id)) {
        const age = resolveDriverAge(d, seasonYear)
        if (age >= 16 && age <= 24 && d.overall <= 78) {
          existingCandidates.push(d)
        }
      }
    }

    // Função auxiliar para recrutar do pool ou gerar
    const recruitDriver = (targetTier: FeederTier, currentGrid: string[]): string => {
      const cfg = targetTier === 'F2' ? f2Cfg : f3Cfg
      // Buscar candidato existente não alocado
      const available = existingCandidates.filter((c) => {
        if (currentGrid.includes(c.id) || f2Grid.includes(c.id) || f3Grid.includes(c.id)) {
          return false
        }
        if (isBlockedFromFeeder(c.id)) return false
        const age = resolveDriverAge(c, seasonYear)
        if (age < cfg.ageRange.min || age > cfg.ageRange.max) return false
        return true
      })

      // Ordenar os disponíveis por proximidade ao OVR ideal
      if (available.length > 0) {
        available.sort((a, b) => {
          const targetMid = (cfg.targetOvrRange.min + cfg.targetOvrRange.max) / 2
          return Math.abs(a.overall - targetMid) - Math.abs(b.overall - targetMid)
        })
        const chosen = available[0]
        return chosen.id
      }

      // Se não há candidatos adequados, gerar determinísticamente via rookieGenerationService
      const seedRng = createSeededRng(
        `${masterSeed}_feeder_fill_${targetTier}_${seasonYear}_${currentGrid.length}`,
      )
      const genResult = rookieGenerationService.generateClass({
        careerSeed: `${masterSeed}_feeder_${targetTier}`,
        seasonYear,
        requestedCount: 1,
        // ROOKIE-SEED-COLLISION-01: sem este salt, cada chamada aqui gerava o MESMO
        // novato (mesmo nome, atributos e id), porque careerSeed e seasonYear são
        // constantes dentro do laço de preenchimento. O grid do F3 chegou a ter 9
        // cópias do mesmo piloto por causa disso.
        seedSalt: `${targetTier}_slot_${currentGrid.length}_${newlyCreatedRookies.length}`,
      })

      if (genResult.candidates.length > 0) {
        const rookie = genResult.candidates[0]
        // Ajustar idade e OVR para a categoria específica
        const ageTarget =
          targetTier === 'F2' ? 19 + Math.floor(seedRng() * 3) : 17 + Math.floor(seedRng() * 3)
        const ovrTarget =
          targetTier === 'F2'
            ? f2Cfg.targetOvrRange.min +
              Math.floor(seedRng() * (f2Cfg.targetOvrRange.max - f2Cfg.targetOvrRange.min))
            : f3Cfg.targetOvrRange.min +
              Math.floor(seedRng() * (f3Cfg.targetOvrRange.max - f3Cfg.targetOvrRange.min))

        rookie.overall = ovrTarget
        rookie.ageAtGeneration = ageTarget

        newlyCreatedRookies.push(rookie as Driver)
        workingCareerState.contracts_ledger.generatedRookies!.push(rookie)
        existingCandidates.push(rookie as Driver)
        return rookie.id
      }

      // Fallback extremo
      return `feeder_fallback_${targetTier}_${seasonYear}_${currentGrid.length}`
    }

    // Completar F2 Grid até gridSize
    while (f2Grid.length < f2Cfg.gridSize) {
      const recruitedId = recruitDriver('F2', f2Grid)
      f2Grid.push(recruitedId)
    }

    // Completar F3 Grid até gridSize
    while (f3Grid.length < f3Cfg.gridSize) {
      const recruitedId = recruitDriver('F3', f3Grid)
      f3Grid.push(recruitedId)
    }

    workingFeederState.tiers.F2.gridDriverIds = f2Grid
    workingFeederState.tiers.F3.gridDriverIds = f3Grid

    // Atualizar registro de drivers no Feeder
    for (const dId of f2Grid) {
      if (!workingFeederState.driversRegistry[dId]) {
        const dObj = resolveAnyDriver(dId, workingCareerState)
        workingFeederState.driversRegistry[dId] = {
          driverId: dId,
          driverName: dObj?.nome || dId,
          currentTier: 'F2',
          seasonsInCurrentTier: 1,
          entrySeasonYear: seasonYear,
          history: [],
        }
      }
    }

    for (const dId of f3Grid) {
      if (!workingFeederState.driversRegistry[dId]) {
        const dObj = resolveAnyDriver(dId, workingCareerState)
        workingFeederState.driversRegistry[dId] = {
          driverId: dId,
          driverName: dObj?.nome || dId,
          currentTier: 'F3',
          seasonsInCurrentTier: 1,
          entrySeasonYear: seasonYear,
          history: [],
        }
      }
    }

    if (newlyCreatedRookies.length > 0) {
      registerProceduralDrivers(workingCareerState.contracts_ledger.generatedRookies!)
    }

    return {
      updatedFeederState: workingFeederState,
      updatedCareerState: workingCareerState,
      newGeneratedRookies: newlyCreatedRookies,
    }
  },

  /**
   * Simulação anual agregada de uma categoria (F3 ou F2).
   * - Várias rodadas matemáticas determinísticas com pontos, vitórias e pódios.
   * - Considera OVR, potencial, consistência, idade e pequena variância determinística.
   * - NÃO garante campeão automático para o maior OVR.
   */
  /**
   * Simula UMA única etapa determinística de uma categoria feeder (F3 ou F2).
   * Reutiliza a exata fórmula de performance: OVR, consistência, potencial, variância determinística.
   * Não altera a temporada inteira; produz um FeederRoundResult.
   */
  simulateTierRound(params: {
    tier: FeederTier
    gridDriverIds: string[]
    roundNumber: number
    f1RoundNumber: number
    seasonYear: number
    careerSeed: string
    careerState: CareerStateRecord
  }): FeederRoundResult {
    const { tier, gridDriverIds, roundNumber, f1RoundNumber, seasonYear, careerSeed, careerState } =
      params
    const cfg = FEEDER_SERIES_CONFIG.tiers[tier]
    const pointsTable = cfg.pointsTable

    const roundRng = createSeededRng(`${careerSeed}_${tier}_${seasonYear}_round_${roundNumber}`)

    // Performance calculada para cada piloto nesta rodada
    const roundPerformances: Array<{
      driverId: string
      driverName: string
      perfScore: number
    }> = []

    for (const id of gridDriverIds) {
      const drv = resolveAnyDriver(id, careerState)
      const ovr = drv?.overall || 60
      const consistency = drv?.consistencia || 60
      const potential = drv ? resolveDriverPotential(drv) : ovr + 5

      // Variância determinística: pilotos mais consistentes têm menor desvio
      const consistencyFactor = consistency / 100
      const varianceMagnitude = (1.0 - consistencyFactor) * 22
      const randomRoll = (roundRng() - 0.5) * 2 * varianceMagnitude

      // Potencial tem influência discreta na performance direta
      const potentialBonus = (potential - ovr) * 0.1

      const perfScore = ovr + randomRoll + potentialBonus
      roundPerformances.push({
        driverId: id,
        driverName: drv?.nome || id,
        perfScore,
      })
    }

    // Ordenar por performance decrescente na corrida
    roundPerformances.sort((a, b) => b.perfScore - a.perfScore)

    const entries: FeederRoundResultEntry[] = roundPerformances.map((rp, idx) => {
      const points = idx < pointsTable.length ? pointsTable[idx] : 0
      return {
        position: idx + 1,
        driverId: rp.driverId,
        driverName: rp.driverName,
        points,
        performanceScore: Math.round(rp.perfScore * 10) / 10,
        isWin: idx === 0,
        isPodium: idx < 3,
        roundNumber,
      }
    })

    const winner = entries[0]
    return {
      tier,
      roundNumber,
      f1RoundNumber,
      seasonYear,
      results: entries,
      winnerDriverId: winner?.driverId || '',
      winnerDriverName: winner?.driverName || '',
    }
  },

  /**
   * Recalcula a tabela de standings acumulada a partir dos resultados de rodadas já disputadas.
   */
  calculateStandingsFromRoundResults(params: {
    tier: FeederTier
    gridDriverIds: string[]
    roundResults: FeederRoundResult[]
    seasonYear: number
    careerState: CareerStateRecord
  }): FeederStandingItem[] {
    const { tier, gridDriverIds, roundResults, seasonYear, careerState } = params

    // Mapear acumulados por piloto
    const scores: Record<
      string,
      {
        driverId: string
        driverName: string
        points: number
        wins: number
        podiums: number
        racesCount: number
        driver: Driver
      }
    > = {}

    for (const id of gridDriverIds) {
      const drv = resolveAnyDriver(id, careerState)
      scores[id] = {
        driverId: id,
        driverName: drv?.nome || id,
        points: 0,
        wins: 0,
        podiums: 0,
        racesCount: 0,
        driver: drv || ({ id, nome: id, overall: 60 } as Driver),
      }
    }

    // FEEDER-STANDINGS-SEASON-01 (12/11/2026): `roundResults` guarda as etapas de TODAS as
    // temporadas (2026 e 2027 convivem na mesma lista). Sem filtrar, os pontos de 2026 eram
    // somados no campeonato de 2027 — e pilotos que já tinham saído da categoria apareciam
    // no Mundial. Medido: 13 pilotos fora do grid atual ainda pontuando no F3.
    const roundResultsDoAno = roundResults.filter(
      (rr) => (rr as unknown as { seasonYear?: number }).seasonYear === seasonYear,
    )

    for (const rr of roundResultsDoAno) {
      for (const entry of rr.results) {
        if (!scores[entry.driverId]) {
          const drv = resolveAnyDriver(entry.driverId, careerState)
          scores[entry.driverId] = {
            driverId: entry.driverId,
            driverName: drv?.nome || entry.driverName || entry.driverId,
            points: 0,
            wins: 0,
            podiums: 0,
            racesCount: 0,
            driver: drv || ({ id: entry.driverId, nome: entry.driverName, overall: 60 } as Driver),
          }
        }
        const item = scores[entry.driverId]
        item.racesCount++
        item.points += entry.points
        if (entry.isWin) item.wins++
        if (entry.isPodium) item.podiums++
      }
    }

    const standingsList = Object.values(scores)
    standingsList.sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points
      if (b.wins !== a.wins) return b.wins - a.wins
      if (b.podiums !== a.podiums) return b.podiums - a.podiums
      return b.driver.overall - a.driver.overall
    })

    return standingsList.map((item, idx) => ({
      position: idx + 1,
      driverId: item.driverId,
      driverName: item.driverName,
      points: item.points,
      wins: item.wins,
      podiums: item.podiums,
      racesCount: item.racesCount,
      seasonYear,
      tier,
      previousOvr: item.driver.overall,
      currentOvr: item.driver.overall,
    }))
  },

  /**
   * PONTO CENTRAL PROGRESSIVO: Processa o avanço de uma etapa F1 para as categorias de base.
   * Verifica se há rodada correspondente para F3 e/ou F2 no calendário.
   * Idempotência estrita por rodada: `FEEDER_ROUND_PROCESSED_{careerId}_{season}_{category}_{round}`.
   */
  async processFeederProgressiveRound(params: {
    career: CareerRecord
    seasonYear: number
    f1Round: number
    careerState: CareerStateRecord
    adapter?: {
      findReceiptByIdempotencyKey?: (key: string) => Promise<any>
      createReceipt?: (receipt: any) => Promise<any>
      updateCareerState?: (id: string, changes: Partial<CareerStateRecord>) => Promise<any>
      getCareerState?: (id: string) => Promise<CareerStateRecord | null>
    }
  }): Promise<{
    simulatedTiers: FeederTier[]
    updatedFeederState: FeederSeriesState
    updatedCareerState: CareerStateRecord
  }> {
    const { career, seasonYear, f1Round, careerState, adapter } = params
    const masterSeed = career.master_seed || `CAREER_${career.id}`

    // 1. Garantir que os grids estejam inicializados e persistidos (FEEDER-INIT-01)
    const initRes = await this.ensureFeederSeasonInitialized({
      career,
      careerState,
      seasonYear,
      adapter,
    })

    let workingFeederState = initRes.updatedFeederState
    let workingCareerState = initRes.updatedCareerState

    const simulatedTiers: FeederTier[] = []
    const tiersToCheck: FeederTier[] = ['F3', 'F2']

    for (const tier of tiersToCheck) {
      const tierCfg = FEEDER_SERIES_CONFIG.tiers[tier]
      const schedule = tierCfg.f1RoundsSchedule || []

      // FEEDER-CATCHUP-01 (12/11/2026): antes esta função só processava a rodada cujo
      // `f1Round` batia EXATAMENTE com uma rodada do calendário da categoria. Se uma etapa
      // da F1 avançasse sem o pipeline rodar (um fechamento interrompido, uma rodada fechada
      // por outro caminho), a rodada da base era perdida para sempre e a categoria ficava
      // atrás — sem que nada indicasse o buraco. A F1 Academy não tem esse problema porque
      // acumula TODAS as rodadas elegíveis até a rodada atual.
      //
      // Agora o feeder faz o mesmo: junta as rodadas agendadas até a F1 atual e processa as
      // que ainda faltam, na ordem. A idempotência por recibo já existente garante que uma
      // rodada processada não seja refeita.
      const elegiveis: Array<{ feederRoundNumber: number; f1RoundScheduled: number }> = []
      for (let sIdx = 0; sIdx < schedule.length; sIdx++) {
        if (schedule[sIdx] <= f1Round) {
          elegiveis.push({ feederRoundNumber: sIdx + 1, f1RoundScheduled: schedule[sIdx] })
        }
      }
      if (elegiveis.length === 0) continue

      for (const eleg of elegiveis) {
        const feederRoundNumber = eleg.feederRoundNumber
        const idempotencyKey = `FEEDER_ROUND_PROCESSED_${career.id}_${seasonYear}_${tier}_${feederRoundNumber}`
        const roundKey = `${seasonYear}_${tier}_${feederRoundNumber}`

        // Verificar idempotência no array em memória primeiro
        if (workingFeederState.processedRounds?.includes(roundKey)) {
          continue
        }

        // Verificar idempotência no backend
        let existingReceipt: any = null
        if (adapter?.findReceiptByIdempotencyKey) {
          existingReceipt = await adapter.findReceiptByIdempotencyKey(idempotencyKey)
        } else {
          try {
            const recs = await pb.collection('career_receipts').getFullList({
              filter: `career_id = "${career.id}" && idempotency_key = "${idempotencyKey}"`,
            })
            existingReceipt = recs[0] || null
          } catch {
            existingReceipt = null
          }
        }

        if (existingReceipt && existingReceipt.status === 'EXECUTED') {
          if (!workingFeederState.processedRounds) workingFeederState.processedRounds = []
          if (!workingFeederState.processedRounds.includes(roundKey)) {
            workingFeederState.processedRounds.push(roundKey)
          }
          continue
        }

        // 2. Antes de simular a rodada, verificar se algum piloto do grid virou titular F1
        // Se virou titular F1, remover do grid e substituir deterministicamente (Seção 38/39)
        const currentGrid = workingFeederState.tiers[tier].gridDriverIds
        let gridModified = false
        const sanitizedGrid: string[] = []

        for (const dId of currentGrid) {
          if (this.isF1RaceSeatDriver(dId, career, workingCareerState)) {
            gridModified = true
            // Não inclui no grid ativo daqui em diante; resultados anteriores já registrados serão preservados
          } else {
            sanitizedGrid.push(dId)
          }
        }

        if (gridModified) {
          workingFeederState.tiers[tier].gridDriverIds = sanitizedGrid
          const reEstablished = this.ensureTierGridsEstablished({
            career,
            careerState: workingCareerState,
            feederState: workingFeederState,
            seasonYear,
          })
          workingFeederState = reEstablished.updatedFeederState
          workingCareerState = reEstablished.updatedCareerState
        }

        // 3. Simular a rodada específica
        const roundResult = this.simulateTierRound({
          tier,
          gridDriverIds: workingFeederState.tiers[tier].gridDriverIds,
          roundNumber: feederRoundNumber,
          // Usa a rodada de F1 em que a etapa FOI AGENDADA, não a rodada atual: numa
          // recuperação de rodada perdida a diferença importa para o histórico.
          f1RoundNumber: eleg.f1RoundScheduled,
          seasonYear,
          careerSeed: masterSeed,
          careerState: workingCareerState,
        })

        // 4. Acumular roundResults e recalcular standings vivos
        if (!workingFeederState.tiers[tier].roundResults) {
          workingFeederState.tiers[tier].roundResults = []
        }
        workingFeederState.tiers[tier].roundResults.push(roundResult)
        workingFeederState.tiers[tier].currentRound = feederRoundNumber

        const updatedStandings = this.calculateStandingsFromRoundResults({
          tier,
          gridDriverIds: workingFeederState.tiers[tier].gridDriverIds,
          roundResults: workingFeederState.tiers[tier].roundResults,
          seasonYear,
          careerState: workingCareerState,
        })
        workingFeederState.tiers[tier].standings = updatedStandings

        // Se concluiu todas as rodadas regulamentares
        if (feederRoundNumber >= tierCfg.roundsCount) {
          workingFeederState.tiers[tier].isCompleted = true
          if (!workingFeederState.champions[seasonYear]) {
            workingFeederState.champions[seasonYear] = {}
          }
          const champ = updatedStandings[0]
          if (champ) {
            workingFeederState.champions[seasonYear][tier] = {
              driverId: champ.driverId,
              driverName: champ.driverName,
              points: champ.points,
            }
          }
        }

        // Registrar roundKey
        if (!workingFeederState.processedRounds) workingFeederState.processedRounds = []
        if (!workingFeederState.processedRounds.includes(roundKey)) {
          workingFeederState.processedRounds.push(roundKey)
        }

        // 5. Gravar recibo canônico por rodada
        const receiptData = {
          career_id: career.id,
          user_id: pb.authStore.record?.id || career.user_id || 'system_ai',
          action_type: 'FEEDER_ROUND_PROCESSED',
          idempotency_key: idempotencyKey,
          payload: {
            careerId: career.id,
            seasonYear,
            tier,
            roundNumber: feederRoundNumber,
            f1Round,
            winnerDriverId: roundResult.winnerDriverId,
            winnerDriverName: roundResult.winnerDriverName,
            processedAt: new Date().toISOString(),
          },
          status: 'EXECUTED',
        }

        if (adapter?.createReceipt) {
          await adapter.createReceipt(receiptData)
        } else {
          try {
            await pb.collection('career_receipts').create(receiptData)
          } catch {
            /* fallback */
          }
        }

        simulatedTiers.push(tier)
      } // fecha o laço de catch-up das rodadas elegíveis
    }

    // Persistir estado se houve simulação
    if (simulatedTiers.length > 0 || !careerState.contracts_ledger?.feederState) {
      if (!workingCareerState.contracts_ledger) {
        workingCareerState.contracts_ledger = {} as ContractsLedger
      }
      workingCareerState.contracts_ledger.feederState = workingFeederState
      if (adapter?.updateCareerState && workingCareerState.id) {
        await adapter.updateCareerState(workingCareerState.id, {
          contracts_ledger: workingCareerState.contracts_ledger,
        })
      }
    }

    return {
      simulatedTiers,
      updatedFeederState: workingFeederState,
      updatedCareerState: workingCareerState,
    }
  },

  /**
   * Simulação anual agregada de uma categoria (F3 ou F2) - Legado / Fallback.
   * - Várias rodadas matemáticas determinísticas com pontos, vitórias e pódios.
   * - Considera OVR, potencial, consistência, idade e pequena variância determinística.
   * - NÃO garante campeão automático para o maior OVR.
   */
  simulateTierSeason(params: {
    tier: FeederTier
    gridDriverIds: string[]
    seasonYear: number
    careerSeed: string
    careerState: CareerStateRecord
  }): {
    standings: FeederStandingItem[]
    champion: { driverId: string; driverName: string; points: number }
  } {
    const { tier, gridDriverIds, seasonYear, careerSeed, careerState } = params
    const cfg = FEEDER_SERIES_CONFIG.tiers[tier]
    const roundsCount = cfg.roundsCount

    // Reutilizar simulateTierRound corrida a corrida
    const roundResults: FeederRoundResult[] = []
    for (let round = 1; round <= roundsCount; round++) {
      const res = this.simulateTierRound({
        tier,
        gridDriverIds,
        roundNumber: round,
        f1RoundNumber: round,
        seasonYear,
        careerSeed,
        careerState,
      })
      roundResults.push(res)
    }

    const standings = this.calculateStandingsFromRoundResults({
      tier,
      gridDriverIds,
      roundResults,
      seasonYear,
      careerState,
    })

    const champ = standings[0]
    const champion = {
      driverId: champ?.driverId || '',
      driverName: champ?.driverName || '',
      points: champ?.points || 0,
    }

    return { standings, champion }
  },

  /**
   * Aplica evolução e desenvolvimento esportivo ao final da temporada.
   * Regras:
   * - Retornos decrescentes (diminishing returns): pilotos com OVR mais alto ganham menos.
   * - Jovens e com alto potencial ganham mais.
   * - Teto canônico estrito em 99 (FEEDER_SERIES_CONFIG.maxAttributeCap).
   * - Não duplica nem interfere no ganho do Academy Track Training (sistemas separados).
   */
  applySeasonDevelopment(params: {
    standings: FeederStandingItem[]
    seasonYear: number
    careerSeed: string
    careerState: CareerStateRecord
  }): {
    developedCount: number
    updatedCareerState: CareerStateRecord
    updatedStandings: FeederStandingItem[]
  } {
    const { standings, seasonYear, careerSeed, careerState } = params
    const workingState = structuredClone(careerState)
    if (!workingState.contracts_ledger) {
      workingState.contracts_ledger = {} as ContractsLedger
    }
    if (!workingState.contracts_ledger.generatedRookies) {
      workingState.contracts_ledger.generatedRookies = []
    }

    const devCfg = FEEDER_SERIES_CONFIG.development
    const devRng = createSeededRng(`${careerSeed}_dev_season_${seasonYear}`)

    let developedCount = 0
    const updatedStandings: FeederStandingItem[] = []

    for (const st of standings) {
      const drv = resolveAnyDriver(st.driverId, workingState)
      if (!drv) {
        updatedStandings.push(st)
        continue
      }

      const ovrBefore = drv.overall
      const age = resolveDriverAge(drv, seasonYear)
      const potential = resolveDriverPotential(drv)

      // Margem até o potencial máximo
      const ceilingMargin = Math.max(0, potential - ovrBefore)

      // Retornos decrescentes: quanto mais próximo do teto ou acima do threshold, menor o ganho
      let diminishingMultiplier = 1.0
      if (ovrBefore >= devCfg.diminishingReturnsThreshold) {
        diminishingMultiplier = devCfg.diminishingReturnsFactor // ex: 0.4
      }

      // Desconto de idade: pilotos acima de 21 anos evoluem mais lentamente na base
      const ageDiscount = Math.max(0, (age - 19) * devCfg.ageFactorDiscount)

      // Bônus de performance: melhor colocação dá um pequeno empurrão a mais
      const standingBonus = Math.max(0, (20 - st.position) * 0.05)

      // Cálculo de evolução determinística
      const rawGain =
        (devCfg.baseGain +
          ceilingMargin * devCfg.potentialMultiplier +
          standingBonus -
          ageDiscount) *
        diminishingMultiplier

      // Ruído estocástico determinístico
      const noise = (devRng() - 0.5) * 0.4
      const calculatedGain = Math.max(0, Math.round(rawGain + noise))

      // Garantir que não ultrapasse o potencial nem o teto 99
      const newOvr = Math.min(
        FEEDER_SERIES_CONFIG.maxAttributeCap,
        Math.min(potential, ovrBefore + calculatedGain),
      )

      if (newOvr > ovrBefore) {
        drv.overall = newOvr
        // Atualizar também nos atributos esportivos de apoio se existirem
        if (drv.ritmo)
          drv.ritmo = Math.min(
            FEEDER_SERIES_CONFIG.maxAttributeCap,
            drv.ritmo + (newOvr - ovrBefore),
          )
        if (drv.consistencia) {
          drv.consistencia = Math.min(
            FEEDER_SERIES_CONFIG.maxAttributeCap,
            drv.consistencia + (newOvr - ovrBefore),
          )
        }

        // Se for um procedural gerado, atualizar no array do ledger
        const procIndex = workingState.contracts_ledger.generatedRookies.findIndex(
          (r) => r.id === drv.id,
        )
        if (procIndex >= 0) {
          workingState.contracts_ledger.generatedRookies[procIndex] = drv as any
        }

        // Também registrar no rookieRegistry se aplicável
        if (drv.id.startsWith('gen_')) {
          registerProceduralDrivers([drv as any])
        }

        developedCount++
      }

      updatedStandings.push({
        ...st,
        currentOvr: drv.overall,
      })
    }

    return {
      developedCount,
      updatedCareerState: workingState,
      updatedStandings,
    }
  },

  /**
   * Avalia e executa as promoções de F3 para F2 e graduações de F2.
   * Regras:
   * - F3 -> F2: Melhores classificados com OVR/potencial compatíveis e espaço disponível (quota máx).
   *   Pilotos podem permanecer quando precisarem de desenvolvimento ou faltar vaga.
   * - F2 -> Graduação: Pilotos que atingiram maturidade ou tempo máximo de F2 são graduados.
   *   Graduados tornam-se disponíveis para o pool de mercado da IA (IA-MARKET-01) e Radar.
   */
  evaluateAndApplyPromotions(params: {
    f3Standings: FeederStandingItem[]
    f2Standings: FeederStandingItem[]
    feederState: FeederSeriesState
    seasonYear: number
    careerState: CareerStateRecord
  }): {
    promotionsF3ToF2: string[]
    graduationsF2: string[]
    updatedFeederState: FeederSeriesState
  } {
    const { f3Standings, f2Standings, feederState, seasonYear, careerState } = params
    const workingFeederState = structuredClone(feederState)
    const f3Cfg = FEEDER_SERIES_CONFIG.tiers.F3
    const f2Cfg = FEEDER_SERIES_CONFIG.tiers.F2

    // 1. Processar F2 -> Graduações
    // Pilotos que atingiram quota de graduação, OVR forte ou limite de anos
    const graduationsF2: string[] = []
    const remainingF2DriverIds: string[] = []

    for (const item of f2Standings) {
      const drv = resolveAnyDriver(item.driverId, careerState)
      const age = drv ? resolveDriverAge(drv, seasonYear) : 22
      const reg = workingFeederState.driversRegistry[item.driverId]
      const seasonsInTier = reg ? reg.seasonsInCurrentTier : 1

      const qualifiesByPerformance =
        item.position <= f2Cfg.promotionQuota &&
        (drv?.overall ?? 0) >= FEEDER_SERIES_CONFIG.promotionCriteria.minOvrForGraduation
      const qualifiesByAgeOrTime =
        age >= f2Cfg.ageRange.max || seasonsInTier >= f2Cfg.maxSeasonsInTier

      if (qualifiesByPerformance || qualifiesByAgeOrTime) {
        graduationsF2.push(item.driverId)
        item.promotedTo = 'GRADUATED'
        if (reg) {
          reg.currentTier = 'GRADUATED'
        }
        if (!workingFeederState.graduatedDriverIds.includes(item.driverId)) {
          workingFeederState.graduatedDriverIds.push(item.driverId)
        }
      } else {
        remainingF2DriverIds.push(item.driverId)
        if (reg) {
          reg.seasonsInCurrentTier++
        }
      }
    }

    // Vagas abertas na F2
    const f2Vacancies = f2Cfg.gridSize - remainingF2DriverIds.length
    const promotionQuota = Math.min(f3Cfg.promotionQuota, f2Vacancies)

    // 2. Processar F3 -> F2
    const promotionsF3ToF2: string[] = []
    const remainingF3DriverIds: string[] = []

    for (const item of f3Standings) {
      const drv = resolveAnyDriver(item.driverId, careerState)
      const age = drv ? resolveDriverAge(drv, seasonYear) : 19
      const reg = workingFeederState.driversRegistry[item.driverId]
      const seasonsInTier = reg ? reg.seasonsInCurrentTier : 1

      const qualifiesForPromotion =
        promotionsF3ToF2.length < promotionQuota &&
        item.position <= FEEDER_SERIES_CONFIG.promotionCriteria.minStandingForPromotion &&
        (drv?.overall ?? 0) >= FEEDER_SERIES_CONFIG.promotionCriteria.minOvrForF2

      if (qualifiesForPromotion) {
        promotionsF3ToF2.push(item.driverId)
        item.promotedTo = 'F2'
        if (reg) {
          reg.currentTier = 'F2'
          reg.seasonsInCurrentTier = 1
        }
      } else {
        // Piloto permanece na F3 ou sai por excesso de idade
        if (age >= f3Cfg.ageRange.max || seasonsInTier >= f3Cfg.maxSeasonsInTier) {
          // Se excedeu idade da F3 mas não subiu, gradua para mercado aberto
          graduationsF2.push(item.driverId)
          item.promotedTo = 'GRADUATED'
          if (reg) reg.currentTier = 'GRADUATED'
          if (!workingFeederState.graduatedDriverIds.includes(item.driverId)) {
            workingFeederState.graduatedDriverIds.push(item.driverId)
          }
        } else {
          remainingF3DriverIds.push(item.driverId)
          if (reg) reg.seasonsInCurrentTier++
        }
      }
    }

    // Atualizar grids para a próxima temporada
    const nextF2Grid = [...remainingF2DriverIds, ...promotionsF3ToF2]
    workingFeederState.tiers.F2.gridDriverIds = nextF2Grid
    workingFeederState.tiers.F3.gridDriverIds = remainingF3DriverIds

    return {
      promotionsF3ToF2,
      graduationsF2,
      updatedFeederState: workingFeederState,
    }
  },

  /**
   * PONTO CENTRAL DE ENTRADA: Processa a temporada completa de Feeder Series.
   * Ordem estrita:
   * 1. Verificação de idempotência via recibo canônico `FEEDER_SEASON_PROCESSED_{careerId}_{season}`.
   * 2. Estabilização de grids persistidos para a temporada (F3 e F2).
   * 3. Simulação determinística agregada de F3 e F2.
   * 4. Aplicação de desenvolvimento e diminishing returns.
   * 5. Avaliação e execução de promoções (F3 -> F2) e graduações (F2 -> GRADUATED).
   * 6. Registro de histórico individual de cada piloto.
   * 7. Gravação do recibo canônico de idempotência.
   */
  async processFeederSeason(params: {
    career: CareerRecord
    seasonYear: number
    careerState: CareerStateRecord
    adapter?: {
      findReceiptByIdempotencyKey?: (key: string) => Promise<any>
      createReceipt?: (receipt: any) => Promise<any>
      updateCareerState?: (id: string, changes: Partial<CareerStateRecord>) => Promise<any>
      getCareerState?: (id: string) => Promise<CareerStateRecord | null>
    }
  }): Promise<ProcessFeederSeasonResult> {
    const { career, seasonYear, careerState, adapter } = params
    const idempotencyKey = `FEEDER_SEASON_PROCESSED_${career.id}_${seasonYear}`

    // 1. Verificação Canônica de Idempotência
    let existingReceipt: any = null
    if (adapter?.findReceiptByIdempotencyKey) {
      existingReceipt = await adapter.findReceiptByIdempotencyKey(idempotencyKey)
    } else {
      try {
        const recs = await pb.collection('career_receipts').getFullList({
          filter: `career_id = "${career.id}" && idempotency_key = "${idempotencyKey}"`,
        })
        existingReceipt = recs[0] || null
      } catch {
        existingReceipt = null
      }
    }

    const currentFeederState = this.ensureFeederStateInitialized(career, careerState, seasonYear)

    if (
      existingReceipt &&
      existingReceipt.status === 'EXECUTED' &&
      currentFeederState.processedSeasons.includes(seasonYear)
    ) {
      return {
        careerId: career.id,
        seasonYear,
        alreadyProcessed: true,
        f3Standings: currentFeederState.tiers.F3.standings,
        f2Standings: currentFeederState.tiers.F2.standings,
        f3Champion: currentFeederState.champions[seasonYear]?.F3,
        f2Champion: currentFeederState.champions[seasonYear]?.F2,
        promotionsF3ToF2: [],
        graduationsF2: [],
        developedDriversCount: 0,
        updatedFeederState: currentFeederState,
        updatedCareerState: careerState,
      }
    }

    // 2. Estabilização e preenchimento dos grids persistidos
    const established = this.ensureTierGridsEstablished({
      career,
      careerState,
      feederState: currentFeederState,
      seasonYear,
    })

    let workingFeederState = established.updatedFeederState
    let workingCareerState = established.updatedCareerState
    const masterSeed = career.master_seed || `CAREER_${career.id}`

    // 3. Simulação Agregada de F3 e F2 ou Aproveitamento dos Resultados Progressivos
    // Se a temporada já foi simulada progressivamente rodada a rodada, NÃO re-simular (Seção 26/27)
    let f3StandingsToUse: FeederStandingItem[] = []
    let f3ChampionToUse: { driverId: string; driverName: string; points: number } | undefined =
      workingFeederState.champions[seasonYear]?.F3

    const f3IsAlreadyProgressive =
      workingFeederState.tiers.F3.standings &&
      workingFeederState.tiers.F3.standings.length > 0 &&
      workingFeederState.tiers.F3.currentRound >= FEEDER_SERIES_CONFIG.tiers.F3.roundsCount

    if (f3IsAlreadyProgressive) {
      f3StandingsToUse = workingFeederState.tiers.F3.standings
      if (!f3ChampionToUse && f3StandingsToUse.length > 0) {
        f3ChampionToUse = {
          driverId: f3StandingsToUse[0].driverId,
          driverName: f3StandingsToUse[0].driverName,
          points: f3StandingsToUse[0].points,
        }
      }
    } else {
      const f3Sim = this.simulateTierSeason({
        tier: 'F3',
        gridDriverIds: workingFeederState.tiers.F3.gridDriverIds,
        seasonYear,
        careerSeed: masterSeed,
        careerState: workingCareerState,
      })
      f3StandingsToUse = f3Sim.standings
      f3ChampionToUse = f3Sim.champion
    }

    let f2StandingsToUse: FeederStandingItem[] = []
    let f2ChampionToUse: { driverId: string; driverName: string; points: number } | undefined =
      workingFeederState.champions[seasonYear]?.F2

    const f2IsAlreadyProgressive =
      workingFeederState.tiers.F2.standings &&
      workingFeederState.tiers.F2.standings.length > 0 &&
      workingFeederState.tiers.F2.currentRound >= FEEDER_SERIES_CONFIG.tiers.F2.roundsCount

    if (f2IsAlreadyProgressive) {
      f2StandingsToUse = workingFeederState.tiers.F2.standings
      if (!f2ChampionToUse && f2StandingsToUse.length > 0) {
        f2ChampionToUse = {
          driverId: f2StandingsToUse[0].driverId,
          driverName: f2StandingsToUse[0].driverName,
          points: f2StandingsToUse[0].points,
        }
      }
    } else {
      const f2Sim = this.simulateTierSeason({
        tier: 'F2',
        gridDriverIds: workingFeederState.tiers.F2.gridDriverIds,
        seasonYear,
        careerSeed: masterSeed,
        careerState: workingCareerState,
      })
      f2StandingsToUse = f2Sim.standings
      f2ChampionToUse = f2Sim.champion
    }

    // 4. Desenvolvimento e evolução dos pilotos
    const f3Dev = this.applySeasonDevelopment({
      standings: f3StandingsToUse,
      seasonYear,
      careerSeed: masterSeed,
      careerState: workingCareerState,
    })
    workingCareerState = f3Dev.updatedCareerState

    const f2Dev = this.applySeasonDevelopment({
      standings: f2StandingsToUse,
      seasonYear,
      careerSeed: masterSeed,
      careerState: workingCareerState,
    })
    workingCareerState = f2Dev.updatedCareerState

    // 5. Promoções e Graduações
    const promoRes = this.evaluateAndApplyPromotions({
      f3Standings: f3Dev.updatedStandings,
      f2Standings: f2Dev.updatedStandings,
      feederState: workingFeederState,
      seasonYear,
      careerState: workingCareerState,
    })
    workingFeederState = promoRes.updatedFeederState

    // 6. Atualizar Standings, Campeões e Histórico no FeederState
    workingFeederState.tiers.F3.standings = f3Dev.updatedStandings
    workingFeederState.tiers.F2.standings = f2Dev.updatedStandings
    workingFeederState.tiers.F3.isCompleted = true
    workingFeederState.tiers.F2.isCompleted = true

    if (!workingFeederState.champions[seasonYear]) {
      workingFeederState.champions[seasonYear] = {}
    }
    if (f3ChampionToUse) workingFeederState.champions[seasonYear].F3 = f3ChampionToUse
    if (f2ChampionToUse) workingFeederState.champions[seasonYear].F2 = f2ChampionToUse

    // Gravar no histórico de cada piloto
    const allResults = [...f3Dev.updatedStandings, ...f2Dev.updatedStandings]
    for (const res of allResults) {
      if (!workingFeederState.historyByDriver[res.driverId]) {
        workingFeederState.historyByDriver[res.driverId] = []
      }
      const histRecord: FeederDriverHistoryRecord = {
        seasonYear,
        tier: res.tier,
        position: res.position,
        points: res.points,
        wins: res.wins,
        podiums: res.podiums,
        ovrStart: res.previousOvr,
        ovrEnd: res.currentOvr,
        promotedTo: res.promotedTo,
      }
      workingFeederState.historyByDriver[res.driverId].push(histRecord)

      // Atualizar no registry individual
      const reg = workingFeederState.driversRegistry[res.driverId]
      if (reg) {
        reg.history.push(histRecord)
      }
    }

    if (!workingFeederState.processedSeasons.includes(seasonYear)) {
      workingFeederState.processedSeasons.push(seasonYear)
    }

    // -----------------------------------------------------------------------
    // FEEDER-SEASON-ADVANCE-01 (20/11/2026) — A BASE PRECISA VIRAR O ANO.
    //
    // DEFEITO MEDIDO (dono, 20/11): a página "Categorias de Base" não mostrava a
    // temporada 2028, mesmo com a F1 já em 2028.
    //
    // CAUSA: `currentSeasonYear` do feederState era gravado UMA ÚNICA VEZ, na
    // inicialização (`existing.currentSeasonYear || currentSeasonYear` — linha 217),
    // e NUNCA era atualizado. Como a página escolhe a temporada exibida por
    // `feederState.currentSeasonYear` (`feederPageService`), ela ficava presa em 2027
    // para sempre, por mais que a temporada da F1 avançasse.
    //
    // Confirmado por varredura: havia só 4 ocorrências de `currentSeasonYear` no
    // serviço inteiro, e todas na leitura/inicialização — nenhuma escrita de avanço.
    //
    // CORREÇÃO: ao fechar uma temporada de base, aponta o ano corrente para a
    // SEQUINTE e reabre os dois tiers para a nova temporada (zera `currentRound` e
    // `isCompleted`). O histórico de 2027 fica intacto em `processedSeasons` e
    // `champions`, que é o que permite ver anos anteriores na tela.
    // -----------------------------------------------------------------------
    const proximaTemporada = seasonYear + 1
    if (proximaTemporada > (workingFeederState.currentSeasonYear || 0)) {
      workingFeederState.currentSeasonYear = proximaTemporada

      // Reabre os tiers para a temporada nova. Sem isso, `isCompleted: true`
      // continuaria valendo e a página acharia a temporada encerrada.
      for (const tier of ['F3', 'F2'] as const) {
        const t = workingFeederState.tiers[tier]
        if (!t) continue
        t.currentRound = 0
        t.isCompleted = false
        // `standings` e `roundResults` NÃO são zerados aqui: `roundResults` é
        // histórico por temporada (filtrado por `seasonYear` na leitura) e apagá-lo
        // destruiria o registro das rodadas de 2027. Os standings do ano novo são
        // reconstruídos pelo processamento da primeira rodada.
      }
    }

    // Persistir feederState dentro do contracts_ledger
    workingCareerState.contracts_ledger.feederState = workingFeederState

    // 7. Gravar Recibo Canônico de Idempotência
    const receiptPayload = {
      careerId: career.id,
      seasonYear,
      f3Champion: f3ChampionToUse,
      f2Champion: f2ChampionToUse,
      promotionsF3ToF2: promoRes.promotionsF3ToF2,
      graduationsF2: promoRes.graduationsF2,
      developedCount: f3Dev.developedCount + f2Dev.developedCount,
      processedAt: new Date().toISOString(),
    }

    const receiptData = {
      career_id: career.id,
      user_id: pb.authStore.record?.id || career.user_id || 'system_ai',
      action_type: 'FEEDER_SEASON_PROCESSED',
      idempotency_key: idempotencyKey,
      payload: receiptPayload,
      status: 'EXECUTED',
    }

    if (adapter?.createReceipt) {
      await adapter.createReceipt(receiptData)
    } else {
      try {
        await pb.collection('career_receipts').create(receiptData)
      } catch {
        /* fallback silencioso */
      }
    }

    // Atualizar careerState via adapter se disponível
    if (adapter?.updateCareerState && workingCareerState.id) {
      await adapter.updateCareerState(workingCareerState.id, {
        contracts_ledger: workingCareerState.contracts_ledger,
      })
    }

    return {
      careerId: career.id,
      seasonYear,
      alreadyProcessed: false,
      f3Standings: f3Dev.updatedStandings,
      f2Standings: f2Dev.updatedStandings,
      f3Champion: f3ChampionToUse,
      f2Champion: f2ChampionToUse,
      promotionsF3ToF2: promoRes.promotionsF3ToF2,
      graduationsF2: promoRes.graduationsF2,
      developedDriversCount: f3Dev.developedCount + f2Dev.developedCount,
      updatedFeederState: workingFeederState,
      updatedCareerState: workingCareerState,
    }
  },

  /**
   * Consulta o status atual de feeder de um piloto.
   */
  getDriverFeederInfo(params: { driverId: string; feederState?: FeederSeriesState | null }): {
    status: FeederDriverStatus
    tierName?: string
    currentStanding?: FeederStandingItem
    history: FeederDriverHistoryRecord[]
  } {
    const { driverId, feederState } = params
    if (!feederState) {
      return { status: 'NONE', history: [] }
    }

    const history = feederState.historyByDriver?.[driverId] || []

    // Verificar se está em F2 ou F3 na temporada corrente
    const f2Item = feederState.tiers?.F2?.standings?.find((s) => s.driverId === driverId)
    if (f2Item) {
      return {
        status: 'F2',
        tierName: FEEDER_SERIES_CONFIG.tiers.F2.name,
        currentStanding: f2Item,
        history,
      }
    }

    const f3Item = feederState.tiers?.F3?.standings?.find((s) => s.driverId === driverId)
    if (f3Item) {
      return {
        status: 'F3',
        tierName: FEEDER_SERIES_CONFIG.tiers.F3.name,
        currentStanding: f3Item,
        history,
      }
    }

    if (feederState.graduatedDriverIds?.includes(driverId)) {
      return {
        status: 'GRADUATED',
        tierName: 'Graduado da Categoria de Base',
        history,
      }
    }

    // Verificar no grid ativo se a simulação ainda não ocorreu
    if (feederState.tiers?.F2?.gridDriverIds?.includes(driverId)) {
      return {
        status: 'F2',
        tierName: FEEDER_SERIES_CONFIG.tiers.F2.name,
        history,
      }
    }

    if (feederState.tiers?.F3?.gridDriverIds?.includes(driverId)) {
      return {
        status: 'F3',
        tierName: FEEDER_SERIES_CONFIG.tiers.F3.name,
        history,
      }
    }

    return {
      status: 'NONE',
      history,
    }
  },
}
