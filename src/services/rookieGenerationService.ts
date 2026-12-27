/**
 * APEX GP MANAGER 2.0 — ROOKIE-GEN-01A
 * Motor procedural e determinístico de novos pilotos novatos (Rookie Generator).
 */

import { ROOKIE_NAME_DATABASE_BY_COUNTRY, getCountryDisplayName } from '@/data/rookieNameDatabase'
import {
  generatedDriverPortraitsService,
  CANONICAL_GENERIC_PORTRAITS,
  GENERIC_PORTRAIT_GENDER,
  type CanonicalGenericPortrait,
} from '@/services/generatedDriverPortraitsService'
import { calculateDriverAgeAtDate } from '@/services/rookieQuotaService'
import type { DriverAttributes } from '@/data/game'
import type {
  GeneratedDriverCandidate,
  RookieArchetypeTier,
  RookieClassGenerationParams,
  RookieClassGenerationResult,
} from '@/types/rookieGeneration'

/** Versão oficial do algoritmo de geração procedural */
export const ROOKIE_GEN_ALGORITHM_VERSION = 'ROOKIE-GEN-1.0'

/**
 * Personalidades canônicas compatíveis com o schema do jogo
 */
export const CANONICAL_PERSONALITIES: readonly DriverAttributes['personality'][] = [
  'equilibrado',
  'analitico',
  'competitivo',
  'agressivo',
  'disciplinado',
]

/**
 * Função de hash determinístico FNV-1a de 32 bits para strings
 */
export function hashString32(str: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * Gerador de números pseudoaleatórios determinístico LCG com estado encapsulado
 */
export interface DeterministicRng {
  /** Retorna número float pseudoaleatório entre [0, 1) */
  next(): number
  /** Retorna inteiro entre [min, max] inclusive */
  nextInt(min: number, max: number): number
  /** Escolhe um elemento de um array */
  pick<T>(array: readonly T[]): T
}

export function createDeterministicRng(seedStr: string): DeterministicRng {
  let s = hashString32(seedStr)
  // Garante que o seed não seja zero
  if (s === 0) s = 0xdeadbeef

  const next = (): number => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0
    return s / 4294967296
  }

  const nextInt = (min: number, max: number): number => {
    if (min >= max) return min
    const range = max - min + 1
    return min + Math.floor(next() * range)
  }

  const pick = <T>(array: readonly T[]): T => {
    if (array.length === 0) {
      throw new Error('[RookieGenerator] Não é possível escolher item de array vazio.')
    }
    const idx = Math.floor(next() * array.length)
    return array[idx]
  }

  return { next, nextInt, pick }
}

/**
 * Cria a sigla canônica de 3 letras (short) a partir do sobrenome e primeiro nome
 */
export function generateDriverShortCode(lastName: string, firstName: string): string {
  // Limpa caracteres especiais mantendo apenas letras ASCII
  const cleanLast = lastName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()

  const cleanFirst = firstName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()

  if (cleanLast.length >= 3) {
    return cleanLast.substring(0, 3)
  }
  const combined = (cleanLast + cleanFirst + 'XXX').substring(0, 3)
  return combined
}

/**
 * Sorteia arquétipo de talento com probabilidades calibradas
 */
function pickArchetypeTier(rng: DeterministicRng): RookieArchetypeTier {
  const roll = rng.next()
  if (roll < 0.04) return 'GENERATIONAL_TALENT' // 4%
  if (roll < 0.28) return 'HIGH_POTENTIAL' // 24% (4 + 24 = 28)
  if (roll < 0.82) return 'SOLID_PROSPECT' // 54% (28 + 54 = 82)
  return 'LIMITED_CEILING' // 18% (82 + 18 = 100)
}

/**
 * Gera atributos esportivos e de potencial coerentes para o arquétipo
 */
interface GeneratedAttributesBundle {
  attrs: DriverAttributes
  overall: number
}

function generateAttributesForTier(
  tier: RookieArchetypeTier,
  rng: DeterministicRng,
): GeneratedAttributesBundle {
  let baseQ: [number, number]
  let baseR: [number, number]
  let baseCons: [number, number]
  let baseOver: [number, number]
  let otherRange: [number, number]
  let potRange: [number, number]
  let devRange: [number, number]

  switch (tier) {
    case 'GENERATIONAL_TALENT':
      // Super prodígio raro: qualifica e corre muito rápido desde cedo (Overall 72-76)
      baseQ = [72, 79]
      baseR = [71, 78]
      baseCons = [68, 76]
      baseOver = [70, 78]
      otherRange = [66, 78]
      potRange = [93, 98]
      devRange = [88, 96]
      break

    case 'HIGH_POTENTIAL':
      // Jovem promissor com alto teto (Overall 63-71)
      baseQ = [63, 72]
      baseR = [62, 71]
      baseCons = [59, 69]
      baseOver = [61, 70]
      otherRange = [58, 70]
      potRange = [85, 92]
      devRange = [78, 88]
      break

    case 'SOLID_PROSPECT':
      // Promessa regular / sólida (Overall 55-63)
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
      // Piloto de entrada com teto restrito (Overall 48-55)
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

  // Fórmula CANÔNICA obrigatória do APEX:
  // Math.round(qPace * 0.3 + rPace * 0.35 + cons * 0.2 + over * 0.15)
  const overall = Math.round(qPace * 0.3 + rPace * 0.35 + consistency * 0.2 + overtaking * 0.15)

  // Invariante de integridade: o potencial máximo NUNCA pode ser menor que o overall atual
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
 * Gera data de nascimento para produzir exatamente a idade desejada na data de referência
 */
function generateBirthDateForAge(
  targetAge: number,
  refYear: number,
  rng: DeterministicRng,
): string {
  const birthYear = refYear - targetAge
  const birthMonth = rng.nextInt(1, 12)
  // Limita a 28 dias para evitar complicações com fevereiro / meses curtos
  const birthDay = rng.nextInt(1, 28)

  const mm = String(birthMonth).padStart(2, '0')
  const dd = String(birthDay).padStart(2, '0')
  return `${birthYear}-${mm}-${dd}`
}

/**
 * Sorteia uma idade inicial entre 16 e 20 anos segundo distribuição ponderada
 * (16 anos: 10%, 17 anos: 25%, 18 anos: 35%, 19 anos: 20%, 20 anos: 10%)
 */
function pickRookieAge(rng: DeterministicRng): number {
  const roll = rng.next()
  if (roll < 0.1) return 16
  if (roll < 0.35) return 17
  if (roll < 0.7) return 18
  if (roll < 0.9) return 19
  return 20
}

/**
 * Função canônica principal de geração de classe de novatos para uma temporada
 */
export function generateRookieClass(
  params: RookieClassGenerationParams,
): RookieClassGenerationResult {
  const {
    careerSeed,
    seasonYear,
    requestedCount,
    generationVersion = ROOKIE_GEN_ALGORITHM_VERSION,
    referenceDate = `${seasonYear}-01-01`,
    seedSalt = '',
  } = params

  if (requestedCount <= 0) {
    return {
      version: generationVersion,
      careerSeed,
      seasonYear,
      generatedCount: 0,
      candidates: [],
      archetypeDistribution: {
        GENERATIONAL_TALENT: 0,
        HIGH_POTENTIAL: 0,
        SOLID_PROSPECT: 0,
        LIMITED_CEILING: 0,
      },
      averageOverall: 0,
      averagePotential: 0,
      generatedAt: new Date().toISOString(),
    }
  }

  // Semente composta determinística
  //
  // ROOKIE-SEED-COLLISION-01 (12/11/2026): a semente era
  // `${careerSeed}_season_${seasonYear}_ver_${version}` — SEM nada que distinguisse uma
  // chamada da outra. Como o feeder pede 1 rooky por vez sempre com o mesmo `careerSeed`
  // (`${masterSeed}_feeder_${tier}`), TODA chamada produzia o MESMO piloto: mesmo nome,
  // mesmos atributos, mesmo id. Foi isso que encheu o grid do F3 com 9 cópias idênticas.
  //
  // `seedSalt` é o que o chamador usa para dizer "este é outro novato": quem preenche o
  // grid passa a posição na fila. Sem salt, o comportamento antigo é preservado.
  const seedString = `${careerSeed}_season_${seasonYear}_ver_${generationVersion}${
    seedSalt ? `_salt_${seedSalt}` : ''
  }`
  const rng = createDeterministicRng(seedString)

  // Rastreamento de retratos ativos no save para evitar duplicatas
  const usedCodesSet = new Set<string>(
    params.usedPortraitCodes ? Array.from(params.usedPortraitCodes) : [],
  )

  // Obter retratos genéricos do pool de 67 disponíveis para a carreira
  const availableGenericPortraits = generatedDriverPortraitsService.assignForCareer(
    `${careerSeed}_portraits`,
    CANONICAL_GENERIC_PORTRAITS.length,
    {
      allowRecycling: false,
      salt: `season_${seasonYear}`,
      usedCodes: usedCodesSet,
    },
  )
  let genericPortraitsUsed = 0

  // ROOKIE-GENDER-PORTRAIT-01: duas filas, uma por gênero, montadas a partir do
  // MESMO embaralhamento determinístico da classe. Cada novato consome da fila do
  // próprio gênero, então a foto sempre combina com o piloto. A ordem é
  // determinística: mesma semente ⇒ mesmos retratos para os mesmos novatos.
  const filaPorGenero: Record<'Masculino' | 'Feminino', CanonicalGenericPortrait[]> = {
    Masculino: [],
    Feminino: [],
  }
  for (const p of availableGenericPortraits) {
    const g = GENERIC_PORTRAIT_GENDER[p.sequenceNumber]
    // Sem classificação ⇒ não usa (nunca inventa gênero para uma arte sem rótulo).
    if (g === 'Masculino' || g === 'Feminino') filaPorGenero[g].push(p)
  }

  const candidates: GeneratedDriverCandidate[] = []
  const usedShorts = new Set<string>()
  const usedFullNames = new Set<string>()

  const archetypeCounts: Record<RookieArchetypeTier, number> = {
    GENERATIONAL_TALENT: 0,
    HIGH_POTENTIAL: 0,
    SOLID_PROSPECT: 0,
    LIMITED_CEILING: 0,
  }

  let totalOverall = 0
  let totalPotential = 0

  const shortSeedHash = hashString32(careerSeed).toString(16).substring(0, 6)

  for (let idx = 0; idx < requestedCount; idx++) {
    const classIndex = idx + 1
    // ROOKIE-ID-COLLISION-01 (12/11/2026): o id do novato era
    // `gen_<seedHash>_<season>_<index>`, com `index` sendo a posição DENTRO do lote
    // pedido. Quem chama pede 1 rookie por vez (`requestedCount: 1`, como faz
    // `recruitDriver` no feeder), então o índice era SEMPRE 1 e todo novato gerado
    // recebia o MESMO id. Medido na carreira dz6x70tw5ce3vbr: 14 entradas em
    // `generatedRookies` com apenas 5 ids, e um grid de F3 com o mesmo piloto 10 vezes.
    //
    // O sufixo passa a sair de um traço do próprio rng da classe: o mesmo lote continua
    // reproduzindo os mesmos ids, mas lotes sucessivos de tamanho 1 não colidem mais.
    const idSuffix = String(10000 + Math.floor(rng.next() * 89999))
    const id = `gen_${shortSeedHash}_${seasonYear}_${idSuffix}`

    // ROOKIE-PORTRAITS-01: Gênero explicitamente registrado no piloto de forma estável
    // Determinístico via rng para não re-sortear a cada execução
    // Proporção compatível com a base canônica (~91% M / ~9% F)
    const generoVal = rng.next() < 0.09 ? 'Feminino' : 'Masculino'

    // ROOKIE-GENDER-PORTRAIT-01 (27/12/2026) — A FOTO TEM DE SER DO MESMO GÊNERO.
    //
    // O defeito: "Thiago Guimarães" (masculino) saía com retrato de mulher. O
    // sorteio de gênero acima já existia, mas o retrato vinha do pool em ORDEM DE
    // ÍNDICE (`availableGenericPortraits[genericPortraitsUsed++]`), sem olhar o
    // gênero. Não havia elo nenhum entre os dois.
    //
    // Agora: monta-se previamente a fila de retratos daquele gênero (embaralhada
    // de forma determinística pela mesma semente da classe) e consome-se dela.
    // Quando a fila do gênero acaba, cai no fallback sem rosto **daquele gênero**
    // (DRV_0256 masculino / DRV_0257 feminino) — nunca no do gênero oposto.
    //
    // Isto é o que sustenta a garantia pedida pelo dono: "quero sempre poder criar
    // novatos". Pool esgotado NUNCA impede a criação; só troca a arte por uma
    // silhueta neutra do gênero correto.
    let portraitAsset: { code: string; assetId: string; url: string }
    let isFallback = false

    // Fila por gênero, calculada uma vez por classe e guardada fora do laço.
    const filaDoGenero = filaPorGenero[generoVal]
    let tomado: CanonicalGenericPortrait | undefined
    while (filaDoGenero && filaDoGenero.length > 0) {
      const candidato = filaDoGenero.shift()!
      if (!usedCodesSet.has(candidato.code)) {
        tomado = candidato
        break
      }
    }

    if (tomado) {
      portraitAsset = { code: tomado.code, assetId: tomado.assetId, url: tomado.url }
      usedCodesSet.add(tomado.code)
      genericPortraitsUsed++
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

    // Seleção de país e nomes plausíveis
    const countryData = rng.pick(ROOKIE_NAME_DATABASE_BY_COUNTRY)
    let firstName = rng.pick(countryData.firstNames)
    let lastName = rng.pick(countryData.lastNames)
    let fullName = `${firstName} ${lastName}`

    // Se houver colisão de nome dentro do mesmo lote, tenta outra combinação
    let retries = 0
    while (usedFullNames.has(fullName) && retries < 15) {
      firstName = rng.pick(countryData.firstNames)
      lastName = rng.pick(countryData.lastNames)
      fullName = `${firstName} ${lastName}`
      retries++
    }
    usedFullNames.add(fullName)

    // Sigla de 3 letras (short)
    let shortCode = generateDriverShortCode(lastName, firstName)
    if (usedShorts.has(shortCode)) {
      const suffixChar = String.fromCharCode(65 + (idx % 26))
      shortCode = (shortCode.substring(0, 2) + suffixChar).substring(0, 3)
    }
    usedShorts.add(shortCode)

    // Idade e data de nascimento
    const targetAge = pickRookieAge(rng)
    const birthDate = generateBirthDateForAge(targetAge, seasonYear, rng)
    const calculatedAge = calculateDriverAgeAtDate(birthDate, referenceDate) ?? targetAge

    // Arquétipo e atributos esportivos
    const archetypeTier = pickArchetypeTier(rng)
    archetypeCounts[archetypeTier]++

    const { attrs, overall } = generateAttributesForTier(archetypeTier, rng)
    totalOverall += overall
    totalPotential += attrs.potentialMax

    const candidate: GeneratedDriverCandidate = {
      id,
      displayIndex: 1000 + classIndex,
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

      isProceduralRookie: true,
      generationAlgorithmVersion: generationVersion,
      careerSeed,
      generationSeasonYear: seasonYear,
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

  const avgOverall = Math.round((totalOverall / requestedCount) * 10) / 10
  const avgPotential = Math.round((totalPotential / requestedCount) * 10) / 10

  return {
    version: generationVersion,
    careerSeed,
    seasonYear,
    generatedCount: candidates.length,
    candidates,
    archetypeDistribution: archetypeCounts,
    averageOverall: avgOverall,
    averagePotential: avgPotential,
    generatedAt: new Date().toISOString(),
  }
}

/**
 * Serviço canônico exportado para geração e consulta de pilotos novatos
 */
export const rookieGenerationService = {
  getAlgorithmVersion(): string {
    return ROOKIE_GEN_ALGORITHM_VERSION
  },

  generateClass(params: RookieClassGenerationParams): RookieClassGenerationResult {
    return generateRookieClass(params)
  },

  /**
   * Persiste uma safra ou lista de novatos aceitos no save da carreira.
   */
  async persistRookiesForCareer(
    careerId: string,
    rookies: GeneratedDriverCandidate[],
    customAdapter?: {
      getCareerState(id: string): Promise<import('./career').CareerStateRecord | null>
      updateCareerState(
        id: string,
        changes: Partial<import('./career').CareerStateRecord>,
      ): Promise<import('./career').CareerStateRecord | null>
    },
  ): Promise<{ addedCount: number; totalRookies: number }> {
    const { careerService } = await import('./career')
    const { registerProceduralDrivers } = await import('./rookieRegistry')

    const stateGetter = customAdapter
      ? () => customAdapter.getCareerState(careerId)
      : () => careerService.getCareerState(careerId)

    const stateUpdater = customAdapter
      ? (id: string, changes: Partial<import('./career').CareerStateRecord>) =>
          customAdapter.updateCareerState(id, changes)
      : (id: string, changes: Partial<import('./career').CareerStateRecord>) =>
          careerService.updateCareerState(id, changes)

    const currentState = await stateGetter()
    if (!currentState) {
      throw new Error(`[RookiePersistence] Estado da carreira ${careerId} não encontrado.`)
    }

    const existingRookies = currentState.contracts_ledger?.generatedRookies || []
    const existingIds = new Set(existingRookies.map((r) => r.id))

    const newToAdd = rookies.filter((r) => !existingIds.has(r.id))
    const updatedRookies = [...existingRookies, ...newToAdd]

    const updatedLedger = {
      ...currentState.contracts_ledger,
      generatedRookies: updatedRookies,
    }

    await stateUpdater(currentState.id || careerId, {
      contracts_ledger: updatedLedger,
    })

    registerProceduralDrivers(updatedRookies)

    return {
      addedCount: newToAdd.length,
      totalRookies: updatedRookies.length,
    }
  },

  /**
   * Carrega os novatos procedurais persistidos na carreira e sincroniza o registro
   */
  async loadPersistedRookies(
    careerId: string,
    customAdapter?: {
      getCareerState(id: string): Promise<import('./career').CareerStateRecord | null>
    },
  ): Promise<GeneratedDriverCandidate[]> {
    const { careerService } = await import('./career')
    const { registerProceduralDrivers } = await import('./rookieRegistry')

    const stateGetter = customAdapter
      ? () => customAdapter.getCareerState(careerId)
      : () => careerService.getCareerState(careerId)

    const currentState = await stateGetter()
    const rookies = currentState?.contracts_ledger?.generatedRookies || []
    if (rookies.length > 0) {
      registerProceduralDrivers(rookies)
    }
    return rookies
  },
}
