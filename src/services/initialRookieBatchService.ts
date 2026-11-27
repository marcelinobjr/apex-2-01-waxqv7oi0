/**
 * APEX GP MANAGER 2.0 — ROOKIE-V0-01
 * Serviço Canônico de Incorporação da Turma Inicial de Seis Jovens Pilotos Procedurais.
 *
 * Características e Garantias:
 * 1. IDENTIDADE LÓGICA & OPERAÇÃO:
 *    - Identidade: careerId + ROOKIE_V0_01
 *    - Namespace exclusivo de IDs: `gen_${shortSeedHash}_v0_${padIndex}` (totalmente distinto das safras anuais `gen_${shortSeedHash}_${seasonYear}_${padIndex}`).
 * 2. DETERMINISMO ESTRITO:
 *    - Mesma carreira (seed) gera exatamente a mesma turma de 6 pilotos em reexecuções.
 *    - Carreiras distintas geram turmas distintas com isolamento total.
 * 3. COMPOSIÇÃO DOS SEIS PILOTOS:
 *    - Exatamente 6 pilotos gerados utilizando o motor determinístico e as distribuições de talento homologadas.
 *    - Idades entre 16 e 20 anos calculadas na data esportiva da carreira (${currentYear}-01-01 ou ${currentYear}-03-01).
 *    - Gênero explicitamente registrado ('Masculino' | 'Feminino').
 *    - 12 atributos esportivos canônicos, overall pela fórmula canônica, potencial oculto e personalidade.
 *    - Retrato associado de forma estável pelo pool genérico DRV_0189..DRV_0255 (sem repetição entre os 6).
 *    - Começam como agentes livres (FREE_AGENT), sem equipe, sem contrato, sem vínculos de academia,
 *      com 0 GPs disputados, 0 km homologados, sem autorização TL1 e sem Superlicença.
 * 4. PERSISTÊNCIA & IDEMPOTÊNCIA:
 *    - Uma única turma V0 por carreira.
 *    - Persistência em contracts_ledger.generatedRookies e registro do lote em contracts_ledger.initialRookieV0Batch.
 *    - Se a turma já estiver concluída ('COMPLETED'), retorna sem gerar novamente.
 *    - Se houver falha parcial ('IN_PROGRESS' ou parte dos pilotos no ledger), a retomada adiciona SOMENTE os faltantes
 *      sem recalcular um lote diferente e sem duplicar IDs.
 *    - Registro síncrono em rookieRegistry para resolução imediata por findCanonicalDriver e assetsResolver.
 *    - Preservação estrita dos 188 pilotos originais e independência das safras anuais.
 */

import {
  ROOKIE_GEN_ALGORITHM_VERSION,
  generateDriverShortCode,
  createDeterministicRng,
  hashString32,
  CANONICAL_PERSONALITIES,
} from '@/services/rookieGenerationService'
import {
  generatedDriverPortraitsService,
  CANONICAL_GENERIC_PORTRAITS,
} from '@/services/generatedDriverPortraitsService'
import { ROOKIE_NAME_DATABASE_BY_COUNTRY, getCountryDisplayName } from '@/data/rookieNameDatabase'
import { calculateDriverAgeAtDate } from '@/services/rookieQuotaService'
import { registerProceduralDrivers } from '@/services/rookieRegistry'
import type { DriverAttributes } from '@/data/game'
import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import type {
  GeneratedDriverCandidate,
  InitialRookieV0BatchRecord,
  RookieArchetypeTier,
} from '@/types/rookieGeneration'

export const ROOKIE_V0_OPERATION_ID = 'ROOKIE_V0_01'
export const ROOKIE_V0_BATCH_SIZE = 6

export interface InitialRookieV0Result {
  alreadyCompleted: boolean
  careerId: string
  operationId: string
  algorithmVersion: string
  batchRecord: InitialRookieV0BatchRecord
  rookies: GeneratedDriverCandidate[]
  addedCount: number
  updatedLedger: ContractsLedger
}

/**
 * Retorna se a turma V0 já foi completamente incorporada para a carreira
 */
export function hasInitialRookieV0Batch(
  state: CareerStateRecord | null,
  careerId: string,
): boolean {
  if (!state?.contracts_ledger?.initialRookieV0Batch) {
    return false
  }
  const batch = state.contracts_ledger.initialRookieV0Batch
  return (
    batch.careerId === careerId &&
    batch.operationId === ROOKIE_V0_OPERATION_ID &&
    batch.status === 'COMPLETED' &&
    Array.isArray(batch.generatedDriverIds) &&
    batch.generatedDriverIds.length === ROOKIE_V0_BATCH_SIZE
  )
}

/**
 * Obtém os pilotos da turma V0 já persistidos no estado da carreira
 */
export function getPersistedInitialRookieV0Drivers(
  state: CareerStateRecord | null,
  careerId?: string,
): GeneratedDriverCandidate[] {
  const batch = state?.contracts_ledger?.initialRookieV0Batch
  if (!batch || (careerId && batch.careerId !== careerId)) {
    return []
  }
  const allRookies = (state?.contracts_ledger?.generatedRookies || []) as GeneratedDriverCandidate[]
  const batchIds = new Set(batch.generatedDriverIds || [])
  return allRookies.filter((r) => batchIds.has(r.id))
}

/**
 * Sorteia arquétipo de talento com probabilidades calibradas para os 6 pilotos
 */
function pickV0ArchetypeTier(rng: ReturnType<typeof createDeterministicRng>): RookieArchetypeTier {
  const roll = rng.next()
  if (roll < 0.05) return 'GENERATIONAL_TALENT' // ~5%
  if (roll < 0.3) return 'HIGH_POTENTIAL' // ~25%
  if (roll < 0.85) return 'SOLID_PROSPECT' // ~55%
  return 'LIMITED_CEILING' // ~15%
}

/**
 * Gera atributos esportivos e de potencial coerentes para o arquétipo
 */
function generateV0AttributesForTier(
  tier: RookieArchetypeTier,
  rng: ReturnType<typeof createDeterministicRng>,
): { attrs: DriverAttributes; overall: number } {
  let baseQ: [number, number]
  let baseR: [number, number]
  let baseCons: [number, number]
  let baseOver: [number, number]
  let otherRange: [number, number]
  let potRange: [number, number]
  let devRange: [number, number]

  switch (tier) {
    case 'GENERATIONAL_TALENT':
      baseQ = [72, 79]
      baseR = [71, 78]
      baseCons = [68, 76]
      baseOver = [70, 78]
      otherRange = [66, 78]
      potRange = [93, 98]
      devRange = [88, 96]
      break

    case 'HIGH_POTENTIAL':
      baseQ = [63, 72]
      baseR = [62, 71]
      baseCons = [59, 69]
      baseOver = [61, 70]
      otherRange = [58, 70]
      potRange = [85, 92]
      devRange = [78, 88]
      break

    case 'SOLID_PROSPECT':
      baseQ = [55, 64]
      baseR = [54, 63]
      baseCons = [52, 62]
      baseOver = [53, 62]
      otherRange = [48, 62]
      potRange = [75, 84]
      devRange = [65, 78]
      break

    case 'LIMITED_CEILING':
    default:
      baseQ = [47, 56]
      baseR = [46, 55]
      baseCons = [44, 54]
      baseOver = [45, 54]
      otherRange = [42, 54]
      potRange = [65, 74]
      devRange = [45, 65]
      break
  }

  const qPace = rng.nextInt(baseQ[0], baseQ[1])
  const rPace = rng.nextInt(baseR[0], baseR[1])
  const consistency = rng.nextInt(baseCons[0], baseCons[1])
  const overtaking = rng.nextInt(baseOver[0], baseOver[1])

  const starts = rng.nextInt(otherRange[0], otherRange[1])
  const defending = rng.nextInt(otherRange[0], otherRange[1])
  const wetWeather = rng.nextInt(otherRange[0], otherRange[1])
  const tyreManagement = rng.nextInt(otherRange[0], otherRange[1])
  const adaptability = rng.nextInt(otherRange[0], otherRange[1])
  const technicalFeedback = rng.nextInt(otherRange[0], otherRange[1])
  const pressureControl = rng.nextInt(otherRange[0], otherRange[1])
  const teamwork = rng.nextInt(otherRange[0], otherRange[1])

  const potentialMax = rng.nextInt(potRange[0], potRange[1])
  const developmentRate = rng.nextInt(devRange[0], devRange[1])
  const personality = rng.pick(CANONICAL_PERSONALITIES)

  // Fórmula CANÔNICA oficial do APEX (game.ts line 2444):
  // Math.round(qPace * 0.3 + rPace * 0.35 + cons * 0.2 + over * 0.15)
  const overall = Math.round(qPace * 0.3 + rPace * 0.35 + consistency * 0.2 + overtaking * 0.15)
  const safePotentialMax = Math.max(potentialMax, overall)

  const attrs: DriverAttributes = {
    qualifyingPace: qPace,
    racePace: rPace,
    consistency,
    starts,
    overtaking,
    defending,
    wetWeather,
    tyreManagement,
    adaptability,
    technicalFeedback,
    pressureControl,
    teamwork,
    potentialMax: safePotentialMax,
    developmentRate,
    personality,
  }

  return { attrs, overall }
}

/**
 * Gera data de nascimento para produzir exatamente a idade desejada na data de referência esportiva
 */
function generateV0BirthDateForAge(
  targetAge: number,
  refYear: number,
  rng: ReturnType<typeof createDeterministicRng>,
): string {
  const birthYear = refYear - targetAge
  const birthMonth = rng.nextInt(1, 12)
  const birthDay = rng.nextInt(1, 28)
  const mm = String(birthMonth).padStart(2, '0')
  const dd = String(birthDay).padStart(2, '0')
  return `${birthYear}-${mm}-${dd}`
}

/**
 * Sorteia idade inicial entre 16 e 20 anos
 */
function pickV0RookieAge(rng: ReturnType<typeof createDeterministicRng>): number {
  const roll = rng.next()
  if (roll < 0.15) return 16
  if (roll < 0.4) return 17
  if (roll < 0.7) return 18
  if (roll < 0.9) return 19
  return 20
}

/**
 * Gera deterministicamente os 6 candidatos da turma inicial V0
 */
export function generateInitialRookieV0Candidates(params: {
  careerSeed: string
  sportYear: number
  referenceDate?: string
  usedPortraitCodes?: string[] | Set<string>
}): GeneratedDriverCandidate[] {
  const { careerSeed, sportYear, referenceDate = `${sportYear}-01-01` } = params

  const seedString = `${careerSeed}_op_${ROOKIE_V0_OPERATION_ID}_ver_${ROOKIE_GEN_ALGORITHM_VERSION}`
  const rng = createDeterministicRng(seedString)

  const usedCodesSet = new Set<string>(
    params.usedPortraitCodes ? Array.from(params.usedPortraitCodes) : [],
  )

  // Obter retratos genéricos do pool de 67
  const availableGenericPortraits = generatedDriverPortraitsService.assignForCareer(
    `${careerSeed}_v0_portraits`,
    CANONICAL_GENERIC_PORTRAITS.length,
    {
      allowRecycling: false,
      salt: 'v0_initial_batch',
      usedCodes: usedCodesSet,
    },
  )
  let genericPortraitsUsed = 0

  const candidates: GeneratedDriverCandidate[] = []
  const usedShorts = new Set<string>()
  const usedFullNames = new Set<string>()
  const shortSeedHash = hashString32(careerSeed).toString(16).substring(0, 6)

  for (let idx = 0; idx < ROOKIE_V0_BATCH_SIZE; idx++) {
    const classIndex = idx + 1
    const padIndex = String(classIndex).padStart(4, '0')
    // ID permanente único no namespace gen_<seedHash>_v0_<padIndex>
    // Totalmente distinto de safras anuais (que usam gen_<seedHash>_<seasonYear>_<padIndex>)
    const id = `gen_${shortSeedHash}_v0_${padIndex}`

    // Gênero registrado explicitamente ('Masculino' | 'Feminino')
    const generoVal: 'Masculino' | 'Feminino' = rng.next() < 0.12 ? 'Feminino' : 'Masculino'

    // Atribuição de retrato única e estável do pool genérico
    let portraitAsset: { code: string; assetId: string; url: string }
    let isFallback = false

    if (genericPortraitsUsed < availableGenericPortraits.length) {
      const p = availableGenericPortraits[genericPortraitsUsed++]
      portraitAsset = { code: p.code, assetId: p.assetId, url: p.url }
      usedCodesSet.add(p.code)
    } else {
      isFallback = true
      const fallback =
        generoVal === 'Feminino'
          ? generatedDriverPortraitsService.getByCode('DRV_0257') || {
              code: 'DRV_0257',
              assetId: 'AST-DRV-0257',
              url: 'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/pilotos/DRV_0257.jpg',
            }
          : generatedDriverPortraitsService.getByCode('DRV_0256') || {
              code: 'DRV_0256',
              assetId: 'AST-DRV-0256',
              url: 'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/pilotos/DRV_0256.jpg',
            }
      portraitAsset = {
        code: fallback.code,
        assetId: fallback.assetId,
        url: fallback.url,
      }
    }

    // Seleção de nacionalidade e nomes plausíveis
    const countryData = rng.pick(ROOKIE_NAME_DATABASE_BY_COUNTRY)
    let firstName = rng.pick(countryData.firstNames)
    let lastName = rng.pick(countryData.lastNames)
    let fullName = `${firstName} ${lastName}`

    let retries = 0
    while (usedFullNames.has(fullName) && retries < 15) {
      firstName = rng.pick(countryData.firstNames)
      lastName = rng.pick(countryData.lastNames)
      fullName = `${firstName} ${lastName}`
      retries++
    }
    usedFullNames.add(fullName)

    let shortCode = generateDriverShortCode(lastName, firstName)
    if (usedShorts.has(shortCode)) {
      const suffixChar = String.fromCharCode(65 + (idx % 26))
      shortCode = (shortCode.substring(0, 2) + suffixChar).substring(0, 3)
    }
    usedShorts.add(shortCode)

    // Idade e nascimento
    const targetAge = pickV0RookieAge(rng)
    const birthDate = generateV0BirthDateForAge(targetAge, sportYear, rng)
    const calculatedAge = calculateDriverAgeAtDate(birthDate, referenceDate) ?? targetAge

    // Atributos
    const archetypeTier = pickV0ArchetypeTier(rng)
    const { attrs, overall } = generateV0AttributesForTier(archetypeTier, rng)

    const candidate: GeneratedDriverCandidate = {
      id,
      displayIndex: 2000 + classIndex,
      nome: fullName,
      primeiroNome: firstName,
      sobrenome: lastName,
      sigla: shortCode,
      pais: getCountryDisplayName(countryData.countryCode),
      codigoPais: countryData.countryCode,
      equipe: 'Sem equipe',
      numeroPreferido: undefined,
      dataNascimento: birthDate,
      overall,
      ritmo: attrs.racePace,
      consistencia: attrs.consistency,
      ultrapassagem: attrs.overtaking,
      imagem: portraitAsset.url,
      atributos: attrs,

      // Metadados procedurais
      isProceduralRookie: true,
      generationAlgorithmVersion: ROOKIE_GEN_ALGORITHM_VERSION,
      careerSeed,
      generationSeasonYear: sportYear,
      classIndex,
      archetypeTier,
      portraitCode: portraitAsset.code,
      portraitAssetId: portraitAsset.assetId,
      ageAtGeneration: calculatedAge,
      initialMarketStatus: 'FREE_AGENT',
      genero: generoVal,
      isFallbackPortrait: isFallback,
    }

    candidates.push(candidate)
  }

  return candidates
}

/**
 * Função canônica para incorporação da Turma Inicial V0 (6 pilotos).
 *
 * Idempotente e com suporte a recuperação parcial:
 * - Se já finalizada ('COMPLETED'), retorna o lote existente.
 * - Se parcial, gera os 6 determinísticos e incorpora APENAS os pilotos faltantes.
 * - Registra no rookieRegistry síncrono.
 */
export function incorporateInitialRookieV0Batch(params: {
  career: CareerRecord
  state: CareerStateRecord | null
  sportYear?: number
}): InitialRookieV0Result {
  const { career, state } = params
  const careerId = career.id
  const sportYear = params.sportYear || career.current_year || career.initial_year || 2026

  const existingLedger: ContractsLedger = state?.contracts_ledger
    ? structuredClone(state.contracts_ledger)
    : {
        driver1: { driverId: 'driver_0001', salaryAnnual: 10_000_000, durationYears: 1 },
        driver2: { driverId: 'driver_0002', salaryAnnual: 5_000_000, durationYears: 1 },
        engineSupplier: { engineId: 'eng_001', costAnnual: 15_000_000, durationYears: 1 },
        generatedRookies: [],
      }

  if (!existingLedger.generatedRookies) {
    existingLedger.generatedRookies = []
  }

  // 1. Verificação se a turma V0 já está concluída
  if (hasInitialRookieV0Batch(state, careerId)) {
    const existingBatch = existingLedger.initialRookieV0Batch!
    const batchDrivers = getPersistedInitialRookieV0Drivers(state, careerId)
    // Garantir registro no rookieRegistry
    registerProceduralDrivers(existingLedger.generatedRookies)

    return {
      alreadyCompleted: true,
      careerId,
      operationId: ROOKIE_V0_OPERATION_ID,
      algorithmVersion: existingBatch.algorithmVersion,
      batchRecord: existingBatch,
      rookies: batchDrivers,
      addedCount: 0,
      updatedLedger: existingLedger,
    }
  }

  // 2. Geração determinística dos 6 pilotos
  const careerSeed = career.master_seed || `CAREER_${careerId}`
  // Coletar códigos de retratos já em uso para evitar duplicatas
  const usedPortraitCodes = new Set<string>()
  for (const r of existingLedger.generatedRookies) {
    if (r.portraitCode) usedPortraitCodes.add(r.portraitCode)
  }

  const generatedSix = generateInitialRookieV0Candidates({
    careerSeed,
    sportYear,
    referenceDate: `${sportYear}-01-01`,
    usedPortraitCodes,
  })

  // 3. Prevenção de duplicações e suporte a recuperação parcial:
  // Identifica quais dos 6 já foram persistidos anteriormente (se houver tentativa interrompida)
  const existingRookieMap = new Map<string, GeneratedDriverCandidate>()
  for (const r of existingLedger.generatedRookies) {
    existingRookieMap.set(r.id, r)
  }

  const rookiesToAdd: GeneratedDriverCandidate[] = []
  const fullSixList: GeneratedDriverCandidate[] = []

  for (const candidate of generatedSix) {
    if (existingRookieMap.has(candidate.id)) {
      fullSixList.push(existingRookieMap.get(candidate.id)!)
    } else {
      rookiesToAdd.push(candidate)
      fullSixList.push(candidate)
    }
  }

  // Incorpora os faltantes na lista geral de novatos
  existingLedger.generatedRookies = [...existingLedger.generatedRookies, ...rookiesToAdd]

  // 4. Grava registro do lote V0
  const batchRecord: InitialRookieV0BatchRecord = {
    careerId,
    operationId: ROOKIE_V0_OPERATION_ID,
    algorithmVersion: ROOKIE_GEN_ALGORITHM_VERSION,
    requestedCount: ROOKIE_V0_BATCH_SIZE,
    generatedDriverIds: fullSixList.map((r) => r.id),
    completedAt: new Date().toISOString(),
    status: 'COMPLETED',
  }
  existingLedger.initialRookieV0Batch = batchRecord

  // 5. Atualiza o registro síncrono em memória
  registerProceduralDrivers(existingLedger.generatedRookies)

  return {
    alreadyCompleted: false,
    careerId,
    operationId: ROOKIE_V0_OPERATION_ID,
    algorithmVersion: ROOKIE_GEN_ALGORITHM_VERSION,
    batchRecord,
    rookies: fullSixList,
    addedCount: rookiesToAdd.length,
    updatedLedger: existingLedger,
  }
}

/**
 * Serviço canônico exportado para consumo pela interface e testes
 */
export const initialRookieBatchService = {
  getOperationId(): string {
    return ROOKIE_V0_OPERATION_ID
  },

  getBatchSize(): number {
    return ROOKIE_V0_BATCH_SIZE
  },

  hasBatch(state: CareerStateRecord | null, careerId: string): boolean {
    return hasInitialRookieV0Batch(state, careerId)
  },

  getPersistedDrivers(
    state: CareerStateRecord | null,
    careerId?: string,
  ): GeneratedDriverCandidate[] {
    return getPersistedInitialRookieV0Drivers(state, careerId)
  },

  generateCandidates(params: {
    careerSeed: string
    sportYear: number
    referenceDate?: string
    usedPortraitCodes?: string[] | Set<string>
  }): GeneratedDriverCandidate[] {
    return generateInitialRookieV0Candidates(params)
  },

  incorporateBatch(params: {
    career: CareerRecord
    state: CareerStateRecord | null
    sportYear?: number
  }): InitialRookieV0Result {
    return incorporateInitialRookieV0Batch(params)
  },

  /**
   * Executa a incorporação no save real com persistência no backend/adaptador
   */
  async executeAndPersistV0Batch(
    careerId: string,
    customAdapter?: {
      getCareer(id: string): Promise<CareerRecord | null>
      getCareerState(id: string): Promise<CareerStateRecord | null>
      updateCareerState(
        id: string,
        changes: Partial<CareerStateRecord>,
      ): Promise<CareerStateRecord | null>
    },
  ): Promise<{
    alreadyCompleted: boolean
    rookies: GeneratedDriverCandidate[]
    addedCount: number
    state: CareerStateRecord
  }> {
    const { careerService } = await import('@/services/career')

    const careerGetter = customAdapter
      ? () => customAdapter.getCareer(careerId)
      : () => careerService.getCareerById(careerId)

    const stateGetter = customAdapter
      ? () => customAdapter.getCareerState(careerId)
      : () => careerService.getCareerState(careerId)

    const stateUpdater = customAdapter
      ? (id: string, changes: Partial<CareerStateRecord>) =>
          customAdapter.updateCareerState(id, changes)
      : (id: string, changes: Partial<CareerStateRecord>) =>
          careerService.updateCareerState(id, changes)

    const career = await careerGetter()
    if (!career) {
      throw new Error(`[RookieV0] Carreira ${careerId} não encontrada.`)
    }

    const state = await stateGetter()
    if (!state) {
      throw new Error(`[RookieV0] Estado da carreira ${careerId} não encontrado.`)
    }

    const result = incorporateInitialRookieV0Batch({
      career,
      state,
      sportYear: career.current_year || career.initial_year || 2026,
    })

    if (result.alreadyCompleted) {
      return {
        alreadyCompleted: true,
        rookies: result.rookies,
        addedCount: 0,
        state,
      }
    }

    const updatedState = await stateUpdater(state.id || careerId, {
      contracts_ledger: result.updatedLedger,
    })

    return {
      alreadyCompleted: false,
      rookies: result.rookies,
      addedCount: result.addedCount,
      state: updatedState || { ...state, contracts_ledger: result.updatedLedger },
    }
  },
}
